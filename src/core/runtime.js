import { AuditLogger } from '../audit/auditLog.js';
import { createAgent } from '../agent/graph.js';
import { createChatModel } from '../agent/llm.js';
import { Embedder } from '../retrieval/embeddings.js';
import { HybridRetriever } from '../retrieval/hybrid.js';
import { loadChunks } from '../retrieval/indexStore.js';
import { Reranker } from '../retrieval/reranker.js';
import { allowedTeams } from '../security/acl.js';
import { LeakGuard } from '../security/leakGuard.js';
import { openDatabase } from '../store/db.js';
import { KnowledgeService } from './knowledgeService.js';

const AGENT_PASSAGES = 4;

/**
 * Builds the shared pieces used by both the MCP server and the REST API.
 * @param {import('../config.js').AppConfig} config
 * @returns {{
 *   db: import('node:sqlite').DatabaseSync,
 *   service: KnowledgeService,
 *   retriever: HybridRetriever,
 *   chunks: import('../retrieval/hybrid.js').IndexedChunk[],
 *   embedder: Embedder,
 *   reranker: Reranker,
 *   warmUp: () => Promise<void>,
 * }}
 */
export function createRuntime(config) {
  const db = openDatabase(config.DB_PATH);
  const chunks = loadChunks(db);
  if (chunks.length === 0) {
    throw new Error('The index is empty. Run "npm run ingest" first.');
  }

  const embedder = new Embedder(config.EMBEDDING_MODEL);
  const reranker = new Reranker(config.RERANKER_MODEL);
  const retriever = new HybridRetriever({ chunks, embedder, reranker });
  const service = new KnowledgeService({
    retriever,
    audit: new AuditLogger(db),
    leakGuard: new LeakGuard(chunks),
  });

  const retrieve = (authContext, query) =>
    retriever.search({ query, allowedTeams: allowedTeams(authContext), topK: AGENT_PASSAGES });
  service.agent = createAgent({ model: createChatModel(config), retrieve });

  const warmUp = async () => {
    await Promise.all([embedder.load(), reranker.load()]);
  };

  return { db, service, retriever, chunks, embedder, reranker, warmUp };
}
