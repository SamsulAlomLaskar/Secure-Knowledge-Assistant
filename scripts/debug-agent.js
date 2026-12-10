import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { createChatModel } from '../src/agent/llm.js';
import { DRAFT_SYSTEM, ROUTE_SYSTEM, passagesPrompt } from '../src/agent/prompts.js';
import { loadConfig, loadDotEnv } from '../src/config.js';
import { Embedder } from '../src/retrieval/embeddings.js';
import { HybridRetriever } from '../src/retrieval/hybrid.js';
import { loadChunks } from '../src/retrieval/indexStore.js';
import { Reranker } from '../src/retrieval/reranker.js';
import { allowedTeams } from '../src/security/acl.js';
import { openDatabase } from '../src/store/db.js';

const [team, ...questionParts] = process.argv.slice(2);
const question = questionParts.join(' ');

async function timed(label, fn) {
  const started = performance.now();
  const value = await fn();
  console.log(`[${label}] ${((performance.now() - started) / 1000).toFixed(1)}s`);
  return value;
}

async function main() {
  loadDotEnv();
  const config = loadConfig();
  const model = createChatModel(config);
  const db = openDatabase(config.DB_PATH);
  const retriever = new HybridRetriever({
    chunks: loadChunks(db),
    embedder: new Embedder(config.EMBEDDING_MODEL),
    reranker: new Reranker(config.RERANKER_MODEL),
  });

  const hits = await timed('retrieve', () =>
    retriever.search({ query: question, allowedTeams: allowedTeams({ team }), topK: 3 }),
  );
  hits.forEach((hit) => console.log(`  ${hit.confidence.toFixed(3)} ${hit.chunk.chunk_id}`));

  const ask = async (system, user) => {
    const response = await model.invoke([new SystemMessage(system), new HumanMessage(user)]);
    return response.content;
  };
  console.log('route :', await timed('route', () => ask(ROUTE_SYSTEM, `Question: ${question}`)));
  const prompt = passagesPrompt(question, hits.map((hit) => hit.chunk));
  console.log('draft :', await timed('draft', () => ask(DRAFT_SYSTEM, prompt)));
  db.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
