import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { z } from 'zod';
import { citationOf } from '../core/knowledgeService.js';
import { NOT_FOUND_MESSAGE } from '../security/errors.js';
import { invokeJson } from './llm.js';
import { DRAFT_SYSTEM, REWRITE_SYSTEM, ROUTE_SYSTEM, passagesPrompt } from './prompts.js';

const PASSAGES_FOR_LLM = 3;

/** Passages scoring below this reranker confidence are noise and are not shown to the model. */
const PASSAGE_MIN_CONFIDENCE = 0.1;

/** Answer words ignored when measuring how well a passage supports an answer. */
const STOP_WORDS = new Set([
  'with', 'that', 'this', 'from', 'have', 'your', 'will', 'must', 'each', 'than', 'their', 'which', 'there',
  'these', 'those', 'when', 'only', 'also', 'into', 'over', 'under', 'such', 'more', 'most', 'been', 'were',
  'they', 'them', 'then', 'would', 'could', 'should', 'about', 'after', 'before',
]);

/** A passage within this score of the best-supporting one is cited as well. */
const SUPPORT_TOLERANCE = 0.1;

/** The top-ranked passage is always cited when it supports at least this share of the answer. */
const TOP_HIT_MIN_SUPPORT = 0.5;

/** A router verdict of off_topic is only trusted while the best passage scores below this confidence. */
const OFF_TOPIC_OVERRIDE_CONFIDENCE = 0.9;

/** Below this reranker confidence the evidence is judged insufficient without asking the model. */
export const GRADE_MIN_CONFIDENCE = 0.5;

const RouteSchema = z.object({ route: z.enum(['knowledge', 'off_topic']) });
const RewriteSchema = z.object({ query: z.string().trim().min(1).max(300) });
const DraftSchema = z.object({
  evidence: z.string().default(''),
  answerable: z.boolean(),
  answer: z.string().default(''),
});

const AgentState = Annotation.Root({
  question: Annotation(),
  authCtx: Annotation(),
  route: Annotation(),
  query: Annotation(),
  retrieved: Annotation(),
  grade: Annotation(),
  attempts: Annotation(),
  answer: Annotation(),
  citations: Annotation(),
  status: Annotation(),
});

/**
 * Pulls every number out of text, ignoring thousands separators ("1,200" becomes "1200").
 * @param {string} text
 * @returns {string[]}
 */
export function numbersIn(text) {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((value) => value.replace(/,/g, '').replace(/\.$/, ''));
}

/**
 * True when every number in the answer also appears in the cited passages.
 * Catches figures the model made up or took from memory.
 * @param {string} answer
 * @param {{ text: string }[]} citedChunks
 * @returns {boolean}
 */
export function numbersAreGrounded(answer, citedChunks) {
  return ungroundedNumbers(answer, citedChunks).length === 0;
}

/**
 * Numbers in the answer that appear in none of the passages.
 * @param {string} answer
 * @param {{ text: string }[]} chunks
 * @returns {string[]}
 */
export function ungroundedNumbers(answer, chunks) {
  const known = new Set(chunks.flatMap((chunk) => numbersIn(chunk.text)));
  return numbersIn(answer).filter((value) => !known.has(value));
}

function contentTokens(text) {
  const tokens = (text.toLowerCase().match(/[a-z]{4,}|\d[\d,]*(?:\.\d+)?/g) ?? []).map((token) => token.replace(/,/g, ''));
  return [...new Set(tokens.filter((token) => !STOP_WORDS.has(token)))];
}

/**
 * Share of the answer's meaningful words and numbers that appear in the passage.
 * @param {string} answer
 * @param {{ text: string }} chunk
 * @returns {number}
 */
export function supportScore(answer, chunk) {
  const answerTokens = contentTokens(answer);
  if (answerTokens.length === 0) {
    return 0;
  }
  const known = new Set(contentTokens(chunk.text));
  return answerTokens.filter((token) => known.has(token)).length / answerTokens.length;
}

/**
 * Chooses the passages to cite: the best-supporting one, and any other within a small margin.
 * Hits arrive in rank order, so ties go to the higher-ranked passage and the citation is always a retrieved passage.
 * @param {string} answer
 * @param {{ chunk: { text: string } }[]} hits
 * @returns {object[]}
 */
export function chooseCitations(answer, hits) {
  const scores = hits.map((hit) => supportScore(answer, hit.chunk));
  const best = Math.max(...scores);
  return hits
    .filter((_hit, index) => scores[index] >= best - SUPPORT_TOLERANCE || (index === 0 && scores[index] >= TOP_HIT_MIN_SUPPORT))
    .map((hit) => hit.chunk);
}

/**
 * Builds the LangGraph workflow:
 * route_question -> retrieve -> grade_evidence -> (rewrite once -> retrieve) -> validate_citations, or refuse.
 *
 * grade_evidence decides whether the retrieved passages contain the answer by asking the model to extract it
 * with citations. A low reranker score skips the model call. The caller's identity travels in `authCtx`,
 * goes straight to `retrieve`, and never appears in a prompt.
 * @param {{
 *   model: { invoke: (messages: object[]) => Promise<{ content: unknown }> },
 *   retrieve: (authContext: object, query: string) => Promise<{ chunk: object, confidence: number | null }[]>,
 * }} dependencies
 * @returns {import('@langchain/langgraph').CompiledStateGraph<any, any, any>}
 */
export function buildAgentGraph({ model, retrieve }) {
  const routeNode = async (state) => {
    const decision = await invokeJson(model, ROUTE_SYSTEM, `Question: ${state.question}`, RouteSchema);
    return { route: decision?.route ?? 'knowledge' };
  };

  const retrieveNode = async (state) => {
    const hits = await retrieve(state.authCtx, state.query);
    const relevant = hits.filter((hit, index) => index === 0 || (hit.confidence ?? 1) >= PASSAGE_MIN_CONFIDENCE);
    return { retrieved: relevant.slice(0, PASSAGES_FOR_LLM) };
  };

  const gradeNode = async (state) => {
    const hits = state.retrieved ?? [];
    const top = hits[0]?.confidence ?? 0;
    if (hits.length === 0 || top < GRADE_MIN_CONFIDENCE) {
      return { grade: 'insufficient', answer: '', citations: [] };
    }
    if (state.route === 'off_topic' && top < OFF_TOPIC_OVERRIDE_CONFIDENCE) {
      return { grade: 'insufficient', answer: '', citations: [], attempts: 1 };
    }

    const prompt = passagesPrompt(state.question, hits.map((hit) => hit.chunk));
    let draft = await invokeJson(model, DRAFT_SYSTEM, prompt, DraftSchema);
    const evidence = hits.map((hit) => hit.chunk);
    const invented = draft?.answerable ? ungroundedNumbers(draft.answer, evidence) : [];
    if (invented.length > 0) {
      const correction = `${prompt}\n\nYour previous answer used figures that are not written in the passages (${invented.join(', ')}). Answer again using only figures that appear in the passages.`;
      draft = await invokeJson(model, DRAFT_SYSTEM, correction, DraftSchema);
    }
    if (!draft?.answerable || draft.answer.trim() === '') {
      return { grade: 'insufficient', answer: '', citations: [] };
    }

    const answer = draft.answer.trim();
    return { grade: 'sufficient', answer, citations: chooseCitations(answer, hits) };
  };

  const rewriteNode = async (state) => {
    const rewritten = await invokeJson(model, REWRITE_SYSTEM, `Question: ${state.question}`, RewriteSchema);
    return { query: rewritten?.query ?? state.question, attempts: (state.attempts ?? 0) + 1 };
  };

  const validateNode = (state) => {
    const cited = state.citations ?? [];
    const evidence = (state.retrieved ?? []).map((hit) => hit.chunk);
    const valid = state.answer !== '' && cited.length > 0 && numbersAreGrounded(state.answer, evidence);
    if (!valid) {
      return { status: 'not_found', answer: NOT_FOUND_MESSAGE, citations: [] };
    }
    const unique = new Map(cited.map((chunk) => [`${chunk.doc_id}#${chunk.section_id}`, citationOf(chunk)]));
    return { status: 'answered', citations: [...unique.values()] };
  };

  const refuseNode = () => ({ status: 'not_found', answer: NOT_FOUND_MESSAGE, citations: [] });

  return new StateGraph(AgentState)
    .addNode('route_question', routeNode)
    .addNode('retrieve', retrieveNode)
    .addNode('grade_evidence', gradeNode)
    .addNode('rewrite', rewriteNode)
    .addNode('validate_citations', validateNode)
    .addNode('refuse', refuseNode)
    .addEdge(START, 'route_question')
    .addEdge('route_question', 'retrieve')
    .addEdge('retrieve', 'grade_evidence')
    .addConditionalEdges(
      'grade_evidence',
      (state) => {
        if (state.grade === 'sufficient') {
          return 'validate_citations';
        }
        return (state.attempts ?? 0) === 0 ? 'rewrite' : 'refuse';
      },
      ['validate_citations', 'rewrite', 'refuse'],
    )
    .addEdge('rewrite', 'retrieve')
    .addConditionalEdges('validate_citations', (state) => (state.status === 'answered' ? END : 'refuse'), [END, 'refuse'])
    .addEdge('refuse', END)
    .compile();
}

/**
 * Wraps the compiled graph in the interface KnowledgeService expects.
 * @param {Parameters<typeof buildAgentGraph>[0]} dependencies
 * @returns {{ run: (authContext: object, question: string) => Promise<{ status: 'answered' | 'not_found', answer: string, citations: object[] }> }}
 */
export function createAgent(dependencies) {
  const graph = buildAgentGraph(dependencies);
  return {
    async run(authContext, question) {
      const finalState = await graph.invoke({ question, authCtx: authContext, query: question, attempts: 0 });
      return {
        status: finalState.status === 'answered' ? 'answered' : 'not_found',
        answer: finalState.status === 'answered' ? finalState.answer : NOT_FOUND_MESSAGE,
        citations: finalState.status === 'answered' ? finalState.citations : [],
      };
    },
  };
}
