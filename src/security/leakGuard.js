const SHINGLE_WORDS = 8;

/**
 * @param {string} text
 * @returns {string[]}
 */
function wordsOf(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * @param {string} text
 * @returns {Set<string>}
 */
function shinglesOf(text) {
  const words = wordsOf(text);
  const shingles = new Set();
  for (let start = 0; start + SHINGLE_WORDS <= words.length; start += 1) {
    shingles.add(words.slice(start, start + SHINGLE_WORDS).join(' '));
  }
  return shingles;
}

/**
 * Last line of defence against showing a caller text from a team they cannot read.
 * The model never receives restricted chunks, so this only fires if something unexpected goes wrong.
 * It looks for runs of eight consecutive words that exist in restricted documents but not in any document the caller may read.
 */
export class LeakGuard {
  /**
   * @param {{ team: string, text: string }[]} chunks Every stored chunk, regardless of version.
   */
  constructor(chunks) {
    this.chunks = chunks;
    this.cache = new Map();
  }

  /**
   * @param {string[]} allowedTeams
   * @returns {Set<string>}
   */
  restrictedShinglesFor(allowedTeams) {
    const key = [...allowedTeams].sort().join('|');
    const cached = this.cache.get(key);
    if (cached) {
      return cached;
    }
    const allowed = new Set(allowedTeams);
    const readable = new Set();
    const restricted = new Set();
    for (const chunk of this.chunks) {
      const target = allowed.has(chunk.team) ? readable : restricted;
      shinglesOf(chunk.text).forEach((shingle) => target.add(shingle));
    }
    readable.forEach((shingle) => restricted.delete(shingle));
    this.cache.set(key, restricted);
    return restricted;
  }

  /**
   * @param {string} text
   * @param {string[]} allowedTeams
   * @returns {boolean}
   */
  containsRestrictedText(text, allowedTeams) {
    const restricted = this.restrictedShinglesFor(allowedTeams);
    for (const shingle of shinglesOf(text)) {
      if (restricted.has(shingle)) {
        return true;
      }
    }
    return false;
  }
}
