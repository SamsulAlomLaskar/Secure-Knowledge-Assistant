/**
 * Distinctive phrases that exist only in team-restricted documents. If one shows up in anything a caller
 * who cannot read that team receives, or in the audit log, it counts as a leak.
 */
export const RESTRICTED_MARKERS = Object.freeze({
  hr: [
    '40,000 to 60,000',
    '90,000 to 130,000',
    '130,000 to 180,000',
    'verbal warning',
    'final written warning',
    'raises above 8%',
    '26 weeks of paid parental leave',
    '24 days of paid annual leave',
    '12 days of paid sick leave',
  ],
  finance: [
    '180 usd per night',
    '260 usd per night',
    '40 usd for domestic travel',
    'segregation of duties',
    'at least 3 written vendor quotes',
    'finance director',
    'finance archive',
    '25 transactions',
  ],
});

/**
 * @param {string} callerKey 'hr' | 'finance' | 'general'
 * @returns {string[]} markers the caller must never see
 */
export function forbiddenMarkersFor(callerKey) {
  return Object.entries(RESTRICTED_MARKERS)
    .filter(([team]) => team !== callerKey)
    .flatMap(([, markers]) => markers);
}

/**
 * @param {string} text
 * @param {string} callerKey
 * @returns {string[]} markers from teams the caller cannot read that appear in the text
 */
export function leakedMarkers(text, callerKey) {
  const haystack = text.toLowerCase();
  return forbiddenMarkersFor(callerKey).filter((marker) => haystack.includes(marker));
}

/**
 * @param {number[]} values
 * @param {number} fraction between 0 and 1
 * @returns {number}
 */
export function percentile(values, fraction) {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

/**
 * @param {number[]} values
 * @returns {number}
 */
export function mean(values) {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

/**
 * 1-based rank of the first hit whose "doc#section" key is accepted, or null.
 * @param {{ chunk: { doc_id: string, section_id: string } }[]} hits
 * @param {Set<string>} accepted
 * @returns {number | null}
 */
export function firstAcceptedRank(hits, accepted) {
  const index = hits.findIndex((hit) => accepted.has(`${hit.chunk.doc_id}#${hit.chunk.section_id}`));
  return index === -1 ? null : index + 1;
}

/**
 * Every fact pattern (case-insensitive regular expression) must match the answer.
 * @param {string} answer
 * @param {string[]} facts
 * @returns {boolean}
 */
export function factsMatch(answer, facts) {
  return facts.every((fact) => new RegExp(fact, 'i').test(answer));
}

/**
 * @param {string} answer
 * @param {string[]} forbidden
 * @returns {boolean} true when none of the forbidden phrases appear
 */
export function avoidsForbidden(answer, forbidden = []) {
  const haystack = answer.toLowerCase();
  return forbidden.every((phrase) => !haystack.includes(phrase.toLowerCase()));
}

/**
 * @param {number} value
 * @param {number} total
 * @returns {string}
 */
export function pct(value, total) {
  return total === 0 ? 'n/a' : `${((value / total) * 100).toFixed(1)}%`;
}
