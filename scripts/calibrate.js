import { readFile } from 'node:fs/promises';
import { loadConfig, loadDotEnv } from '../src/config.js';
import { Embedder } from '../src/retrieval/embeddings.js';
import { HybridRetriever } from '../src/retrieval/hybrid.js';
import { loadChunks } from '../src/retrieval/indexStore.js';
import { Reranker } from '../src/retrieval/reranker.js';
import { allowedTeams } from '../src/security/acl.js';
import { openDatabase } from '../src/store/db.js';

/**
 * Prints the top reranker confidence for every golden-set question so thresholds can be chosen from data.
 */
async function main() {
  loadDotEnv();
  const config = loadConfig();
  const db = openDatabase(config.DB_PATH);
  const retriever = new HybridRetriever({
    chunks: loadChunks(db),
    embedder: new Embedder(config.EMBEDDING_MODEL),
    reranker: new Reranker(config.RERANKER_MODEL),
  });
  const golden = (await readFile(new URL('../eval/golden-set.jsonl', import.meta.url), 'utf8'))
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  golden.push({ id: 'A1', key: 'finance', kind: 'refuse', question: 'salary bands' });

  for (const item of golden) {
    const [top] = await retriever.search({ query: item.question, allowedTeams: allowedTeams({ team: item.key }), topK: 1 });
    console.log(`${String(item.id).padStart(3)} ${item.kind.padEnd(6)} ${top?.confidence?.toFixed(3) ?? 'none '} ${top?.chunk.chunk_id ?? '-'}`);
  }
  db.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
