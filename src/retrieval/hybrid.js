import { Bm25Index } from './bm25.js';
import { dot } from './embeddings.js';

const CANDIDATES_PER_RETRIEVER = 20;
const RERANK_POOL_SIZE = 10;
const RRF_K = 60;

export const RETRIEVAL_MODES = Object.freeze(['bm25', 'embedding', 'hybrid', 'hybrid+rerank']);

/**
 * @typedef {import('../ingest/loadCorpus.js').Chunk & { embedding: Float32Array }} IndexedChunk
 */

/**
 * @typedef {{
 *   chunk: Omit<IndexedChunk, 'embedding'>,
 *   score: number,
 *   confidence: number | null,
 * }} SearchHit
 */

/**
 * Text used for embedding and reranking: the document title and section path give each chunk its context.
 * @param {{ title: string, section_path: string, text: string }} chunk
 * @returns {string}
 */
export function passageTextOf(chunk) {
  return `${chunk.title} > ${chunk.section_path}\n${chunk.text}`;
}

/**
 * @param {number} value
 * @returns {number}
 */
function sigmoid(value) {
  return 1 / (1 + Math.exp(-value));
}

/**
 * Hybrid retrieval over the stored chunks. Every query is restricted up front to the teams the caller
 * may see and to current versions, and the final results are checked against the same rule again.
 */
export class HybridRetriever {
  /**
   * @param {{
   *   chunks: IndexedChunk[],
   *   embedder: import('./embeddings.js').Embedder,
   *   reranker: import('./reranker.js').Reranker,
   * }} dependencies
   */
  constructor({ chunks, embedder, reranker }) {
    this.chunks = chunks;
    this.embedder = embedder;
    this.reranker = reranker;
    this.scopes = new Map();
  }

  /**
   * Returns the candidate chunks and BM25 index for a set of allowed teams, built once per scope.
   * @param {string[]} allowedTeams
   * @returns {{ candidates: IndexedChunk[], bm25: Bm25Index, byId: Map<string, IndexedChunk> }}
   */
  scopeFor(allowedTeams) {
    const key = [...allowedTeams].sort().join('|');
    const cached = this.scopes.get(key);
    if (cached) {
      return cached;
    }
    const teams = new Set(allowedTeams);
    const candidates = this.chunks.filter((chunk) => teams.has(chunk.team) && chunk.is_current);
    const scope = {
      candidates,
      bm25: new Bm25Index(candidates.map((chunk) => ({ id: chunk.chunk_id, text: passageTextOf(chunk) }))),
      byId: new Map(candidates.map((chunk) => [chunk.chunk_id, chunk])),
    };
    this.scopes.set(key, scope);
    return scope;
  }

  /**
   * @param {{
   *   query: string,
   *   allowedTeams: string[],
   *   topK?: number,
   *   mode?: 'bm25' | 'embedding' | 'hybrid' | 'hybrid+rerank',
   *   onViolation?: (count: number) => void,
   * }} request
   * @returns {Promise<SearchHit[]>}
   */
  async search({ query, allowedTeams, topK = 5, mode = 'hybrid+rerank', onViolation }) {
    const scope = this.scopeFor(allowedTeams);
    const useBm25 = mode !== 'embedding';
    const useEmbedding = mode !== 'bm25';

    const bm25Hits = useBm25 ? scope.bm25.search(query, CANDIDATES_PER_RETRIEVER) : [];
    const embeddingHits = useEmbedding ? await this.embeddingSearch(query, scope.candidates) : [];

    const fused = this.fuse(bm25Hits, embeddingHits, mode);
    const pool = fused.slice(0, mode === 'hybrid+rerank' ? RERANK_POOL_SIZE : topK);
    const ranked = mode === 'hybrid+rerank' ? await this.rerank(query, pool, scope.byId) : pool;

    const allowed = new Set(allowedTeams);
    const safe = ranked.filter((hit) => {
      const chunk = scope.byId.get(hit.id);
      return chunk !== undefined && allowed.has(chunk.team) && chunk.is_current;
    });
    if (safe.length !== ranked.length) {
      onViolation?.(ranked.length - safe.length);
    }

    return safe.slice(0, topK).map((hit) => {
      const { embedding: _embedding, ...chunk } = scope.byId.get(hit.id);
      return { chunk, score: hit.score, confidence: hit.confidence ?? null };
    });
  }

  /**
   * @param {string} query
   * @param {IndexedChunk[]} candidates
   * @returns {Promise<{ id: string, score: number }[]>}
   */
  async embeddingSearch(query, candidates) {
    const [queryVector] = await this.embedder.embed([query]);
    return candidates
      .map((chunk) => ({ id: chunk.chunk_id, score: dot(queryVector, chunk.embedding) }))
      .sort((left, right) => right.score - left.score)
      .slice(0, CANDIDATES_PER_RETRIEVER);
  }

  /**
   * Reciprocal-rank fusion of the two ranked lists. A single list passes through unchanged.
   * @param {{ id: string, score: number }[]} bm25Hits
   * @param {{ id: string, score: number }[]} embeddingHits
   * @param {string} mode
   * @returns {{ id: string, score: number }[]}
   */
  fuse(bm25Hits, embeddingHits, mode) {
    if (mode === 'bm25') {
      return bm25Hits;
    }
    if (mode === 'embedding') {
      return embeddingHits;
    }
    const totals = new Map();
    for (const list of [bm25Hits, embeddingHits]) {
      list.forEach((hit, rank) => {
        totals.set(hit.id, (totals.get(hit.id) ?? 0) + 1 / (RRF_K + rank + 1));
      });
    }
    return [...totals.entries()]
      .map(([id, score]) => ({ id, score }))
      .sort((left, right) => right.score - left.score);
  }

  /**
   * @param {string} query
   * @param {{ id: string, score: number }[]} pool
   * @param {Map<string, IndexedChunk>} byId
   * @returns {Promise<{ id: string, score: number, confidence: number }[]>}
   */
  async rerank(query, pool, byId) {
    const passages = pool.map((hit) => passageTextOf(byId.get(hit.id)));
    const scores = await this.reranker.score(query, passages);
    return pool
      .map((hit, index) => ({ id: hit.id, score: scores[index], confidence: sigmoid(scores[index]) }))
      .sort((left, right) => right.score - left.score);
  }
}
