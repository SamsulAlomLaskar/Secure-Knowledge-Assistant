import { loadConfig, loadDotEnv } from '../src/config.js';
import { loadCorpus } from '../src/ingest/loadCorpus.js';
import { Embedder } from '../src/retrieval/embeddings.js';
import { passageTextOf } from '../src/retrieval/hybrid.js';
import { saveChunks } from '../src/retrieval/indexStore.js';
import { openDatabase } from '../src/store/db.js';

async function main() {
  loadDotEnv();
  const config = loadConfig();

  const chunks = await loadCorpus(config.DOCS_DIR);
  console.log(`Ingested ${chunks.length} chunks from ${new Set(chunks.map((chunk) => chunk.source_path)).size} files`);

  const embedder = new Embedder(config.EMBEDDING_MODEL);
  const vectors = await embedder.embed(chunks.map(passageTextOf));

  const db = openDatabase(config.DB_PATH);
  saveChunks(db, chunks, vectors);
  db.close();
  console.log(`Stored ${chunks.length} chunks with embeddings in ${config.DB_PATH}`);
}

main().catch((error) => {
  console.error(`Index build failed: ${error.message}`);
  process.exitCode = 1;
});
