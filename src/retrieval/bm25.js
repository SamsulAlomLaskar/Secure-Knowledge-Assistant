const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'do', 'does', 'for', 'from', 'how', 'i', 'in', 'is', 'it',
  'my', 'of', 'on', 'or', 'the', 'to', 'what', 'when', 'which', 'who', 'with', 'you', 'your',
]);

const K1 = 1.5;
const B = 0.75;

/**
 * Lowercases text and splits it into alphanumeric tokens, dropping common stopwords.
 * @param {string} text
 * @returns {string[]}
 */
export function tokenize(text) {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0 && !STOPWORDS.has(token));
}

/**
 * Small in-memory BM25 index. Statistics are computed only over the documents it is given,
 * so a scoped index never carries information about documents outside the caller's scope.
 */
export class Bm25Index {
  /**
   * @param {{ id: string, text: string }[]} documents
   */
  constructor(documents) {
    this.entries = documents.map((doc) => {
      const tokens = tokenize(doc.text);
      const termCounts = new Map();
      for (const token of tokens) {
        termCounts.set(token, (termCounts.get(token) ?? 0) + 1);
      }
      return { id: doc.id, length: tokens.length, termCounts };
    });

    this.documentFrequency = new Map();
    for (const entry of this.entries) {
      for (const term of entry.termCounts.keys()) {
        this.documentFrequency.set(term, (this.documentFrequency.get(term) ?? 0) + 1);
      }
    }
    const totalLength = this.entries.reduce((sum, entry) => sum + entry.length, 0);
    this.averageLength = this.entries.length > 0 ? totalLength / this.entries.length : 0;
  }

  /**
   * Returns document ids with a positive score, best first.
   * @param {string} query
   * @param {number} limit
   * @returns {{ id: string, score: number }[]}
   */
  search(query, limit) {
    const terms = [...new Set(tokenize(query))];
    const total = this.entries.length;

    return this.entries
      .map((entry) => {
        const score = terms.reduce((sum, term) => {
          const frequency = entry.termCounts.get(term) ?? 0;
          if (frequency === 0) {
            return sum;
          }
          const documents = this.documentFrequency.get(term) ?? 0;
          const idf = Math.log(1 + (total - documents + 0.5) / (documents + 0.5));
          const norm = frequency + K1 * (1 - B + (B * entry.length) / (this.averageLength || 1));
          return sum + (idf * frequency * (K1 + 1)) / norm;
        }, 0);
        return { id: entry.id, score };
      })
      .filter((hit) => hit.score > 0)
      .sort((left, right) => right.score - left.score)
      .slice(0, limit);
  }
}
