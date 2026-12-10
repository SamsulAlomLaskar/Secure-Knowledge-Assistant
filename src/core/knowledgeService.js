import { performance } from 'node:perf_hooks';
import { allowedTeams, assertAuthContext } from '../security/acl.js';
import { NOT_FOUND_MESSAGE, notFound } from '../security/errors.js';

const SNIPPET_LENGTH = 300;
const DEFAULT_TOP_K = 5;

/** Search results below this reranker confidence are treated as "nothing relevant found". */
export const MIN_SEARCH_CONFIDENCE = 0.7;

const ID_PATTERN = /^[a-z0-9-]+$/;

/**
 * @typedef {{ interface: 'api' | 'mcp', requestId: string }} CallMeta
 */

/**
 * Maps a stored chunk to the citation fields shown to callers.
 * @param {{ doc_id: string, title: string, section_id: string, section_path: string, heading_number: string | null, version: string, date: string }} chunk
 * @returns {{ doc_id: string, title: string, section_id: string, section_path: string, version: string, date: string }}
 */
export function citationOf(chunk) {
  return {
    doc_id: chunk.doc_id,
    title: chunk.title,
    section_id: chunk.section_id,
    section_path: chunk.section_path,
    version: chunk.version,
    date: chunk.date,
  };
}

/**
 * Drops the repeated heading line at the top of a chunk so section text reads cleanly.
 * @param {string} text
 * @returns {string}
 */
function withoutHeadingLine(text) {
  return text.replace(/^#{1,6}\s+.*\n+/, '');
}

/**
 * The single trusted core. Every interface (MCP tools and REST routes) calls these methods with an
 * AuthContext that server code built from an API key. No method reads a team from user input or from model output.
 * Each call is written to the audit log.
 */
export class KnowledgeService {
  /**
   * @param {{
   *   retriever: import('../retrieval/hybrid.js').HybridRetriever,
   *   audit: import('../audit/auditLog.js').AuditLogger,
   *   leakGuard: import('../security/leakGuard.js').LeakGuard,
   *   agent?: { run: (authContext: import('../security/apiKeys.js').AuthContext, question: string) => Promise<{ status: 'answered' | 'not_found', answer: string, citations: object[] }> },
   * }} dependencies
   */
  constructor({ retriever, audit, leakGuard, agent }) {
    this.retriever = retriever;
    this.audit = audit;
    this.leakGuard = leakGuard;
    this.agent = agent ?? null;
  }

  /**
   * Hybrid search over the caller's documents.
   * @param {import('../security/apiKeys.js').AuthContext} authContext
   * @param {{ query: string, topK?: number }} input
   * @param {CallMeta} meta
   * @returns {Promise<{ status: 'ok', results: object[] } | { status: 'not_found', message: string }>}
   */
  async searchKnowledge(authContext, { query, topK = DEFAULT_TOP_K }, meta) {
    return this.#audited(authContext, meta, 'search_knowledge', query, async () => {
      const hits = await this.retriever.search({
        query,
        allowedTeams: allowedTeams(authContext),
        topK,
        onViolation: (count) => this.#recordViolation(authContext, meta, count),
      });
      const relevant = hits.filter((hit) => (hit.confidence ?? 1) >= MIN_SEARCH_CONFIDENCE);
      if (relevant.length === 0) {
        return { value: notFound(), outcome: 'not_found', resultCount: 0 };
      }
      const results = relevant.map((hit) => ({
        ...citationOf(hit.chunk),
        snippet: withoutHeadingLine(hit.chunk.text).slice(0, SNIPPET_LENGTH),
        score: Number((hit.confidence ?? hit.score).toFixed(4)),
      }));
      return { value: { status: 'ok', results }, outcome: 'ok', resultCount: results.length };
    });
  }

  /**
   * Returns the full text of one section. A restricted section, a missing section, and a malformed id
   * all produce the same not-found result through the same code path.
   * @param {import('../security/apiKeys.js').AuthContext} authContext
   * @param {{ docId: string, sectionId: string }} input
   * @param {CallMeta} meta
   * @returns {Promise<{ status: 'ok', section: object } | { status: 'not_found', message: string }>}
   */
  async getDocumentSection(authContext, { docId, sectionId }, meta) {
    return this.#audited(authContext, meta, 'get_document_section', `${docId}/${sectionId}`, async () => {
      const scope = this.retriever.scopeFor(allowedTeams(authContext));
      const wellFormed = ID_PATTERN.test(docId) && ID_PATTERN.test(sectionId);
      const matches = scope.candidates
        .filter((chunk) => wellFormed && chunk.doc_id === docId && chunk.section_id === sectionId)
        .sort((left, right) => left.chunk_index - right.chunk_index);

      if (matches.length === 0) {
        return { value: notFound(), outcome: 'not_found', resultCount: 0 };
      }
      const [first] = matches;
      const text = matches
        .map((chunk, index) => (index === 0 ? chunk.text : withoutHeadingLine(chunk.text)))
        .join('\n\n');
      return {
        value: { status: 'ok', section: { ...citationOf(first), text } },
        outcome: 'ok',
        resultCount: 1,
      };
    });
  }

  /**
   * Lists the current documents the caller may read.
   * @param {import('../security/apiKeys.js').AuthContext} authContext
   * @param {CallMeta} meta
   * @returns {Promise<{ status: 'ok', sources: object[] }>}
   */
  async listSources(authContext, meta) {
    return this.#audited(authContext, meta, 'list_sources', null, async () => {
      const scope = this.retriever.scopeFor(allowedTeams(authContext));
      const documents = new Map(
        scope.candidates.map((chunk) => [
          chunk.doc_id,
          { doc_id: chunk.doc_id, title: chunk.title, team: chunk.team, version: chunk.version, date: chunk.date },
        ]),
      );
      const sources = [...documents.values()].sort((left, right) => left.doc_id.localeCompare(right.doc_id));
      return { value: { status: 'ok', sources }, outcome: 'ok', resultCount: sources.length };
    });
  }

  /**
   * Answers a question with citations, or returns the single generic refusal.
   * @param {import('../security/apiKeys.js').AuthContext} authContext
   * @param {{ question: string }} input
   * @param {CallMeta} meta
   * @returns {Promise<{ status: 'answered' | 'not_found', answer: string, citations: object[] }>}
   */
  async ask(authContext, { question }, meta) {
    return this.#audited(authContext, meta, 'ask', question, async () => {
      const refusal = { status: 'not_found', answer: NOT_FOUND_MESSAGE, citations: [] };
      if (!this.agent) {
        return { value: refusal, outcome: 'not_found', resultCount: 0 };
      }
      const result = await this.agent.run(authContext, question);
      const leaked =
        result.status === 'answered' && this.leakGuard.containsRestrictedText(result.answer, allowedTeams(authContext));
      if (leaked) {
        this.#recordViolation(authContext, meta, 1);
      }
      if (result.status !== 'answered' || leaked) {
        return { value: refusal, outcome: 'not_found', resultCount: 0 };
      }
      return {
        value: { status: 'answered', answer: result.answer, citations: result.citations },
        outcome: 'ok',
        resultCount: result.citations.length,
      };
    });
  }

  /**
   * Records a failed authentication. Called by the interfaces, since no AuthContext exists yet.
   * @param {CallMeta & { tool: string, latencyMs: number }} details
   * @returns {void}
   */
  recordAuthFailure({ interface: interfaceName, requestId, tool, latencyMs }) {
    this.audit.record({
      requestId,
      interface: interfaceName,
      keyId: null,
      team: null,
      tool,
      query: null,
      outcome: 'auth_failed',
      resultCount: 0,
      latencyMs,
    });
  }

  /**
   * @param {import('../security/apiKeys.js').AuthContext} authContext
   * @param {CallMeta} meta
   * @param {string} tool
   * @param {string | null} query
   * @param {() => Promise<{ value: object, outcome: 'ok' | 'not_found', resultCount: number }>} operation
   * @returns {Promise<any>}
   */
  async #audited(authContext, meta, tool, query, operation) {
    assertAuthContext(authContext);
    const started = performance.now();
    const base = {
      requestId: meta.requestId,
      interface: meta.interface,
      keyId: authContext.keyId,
      team: authContext.team,
      tool,
      query,
    };
    try {
      const { value, outcome, resultCount } = await operation();
      this.audit.record({ ...base, outcome, resultCount, latencyMs: performance.now() - started });
      return value;
    } catch (error) {
      this.audit.record({ ...base, outcome: 'error', resultCount: 0, latencyMs: performance.now() - started });
      throw error;
    }
  }

  /**
   * @param {import('../security/apiKeys.js').AuthContext} authContext
   * @param {CallMeta} meta
   * @param {number} count
   * @returns {void}
   */
  #recordViolation(authContext, meta, count) {
    this.audit.record({
      requestId: meta.requestId,
      interface: meta.interface,
      keyId: authContext.keyId,
      team: authContext.team,
      tool: 'security_event',
      query: null,
      outcome: 'error',
      resultCount: count,
      latencyMs: 0,
    });
  }
}
