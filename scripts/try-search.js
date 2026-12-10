import { loadConfig, loadDotEnv } from '../src/config.js';
import { Embedder } from '../src/retrieval/embeddings.js';
import { HybridRetriever } from '../src/retrieval/hybrid.js';
import { loadChunks } from '../src/retrieval/indexStore.js';
import { Reranker } from '../src/retrieval/reranker.js';
import { openDatabase } from '../src/store/db.js';

const [team, ...queryParts] = process.argv.slice(2);
const query = queryParts.join(' ');
const allowedTeams = team === 'general' ? ['all'] : [team, 'all'];

async function main() {
  loadDotEnv();
  const config = loadConfig();
  const db = openDatabase(config.DB_PATH);
  const retriever = new HybridRetriever({
    chunks: loadChunks(db),
    embedder: new Embedder(config.EMBEDDING_MODEL),
    reranker: new Reranker(config.RERANKER_MODEL),
  });

  const hits = await retriever.search({ query, allowedTeams, topK: 4 });
  hits.forEach((hit) => {
    console.log(`${hit.confidence?.toFixed(3)} ${hit.chunk.chunk_id}  [${hit.chunk.section_path}]`);
  });
  if (hits.length === 0) {
    console.log('(no results)');
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
