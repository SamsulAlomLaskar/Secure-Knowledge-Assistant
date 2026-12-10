const MAX_QUERY_LENGTH = 500;
const KEY_PATTERN = /ska_[A-Za-z0-9_-]{16,}/g;

/**
 * Removes anything shaped like an API key from text before it is stored.
 * @param {string} text
 * @returns {string}
 */
export function redactSecrets(text) {
  return text.replace(KEY_PATTERN, '[redacted-key]');
}

/**
 * @typedef {{
 *   requestId: string,
 *   interface: 'api' | 'mcp',
 *   keyId: string | null,
 *   team: string | null,
 *   tool: string,
 *   query: string | null,
 *   outcome: 'ok' | 'not_found' | 'auth_failed' | 'error',
 *   resultCount: number,
 *   latencyMs: number,
 * }} AuditEntry
 */

/**
 * Writes one row per call to the audit_log table. Rows hold the time, team, tool, query, and outcome,
 * and never hold raw API keys, headers, answers, or document text.
 */
export class AuditLogger {
  /**
   * @param {import('node:sqlite').DatabaseSync} db
   */
  constructor(db) {
    this.insert = db.prepare(`
      INSERT INTO audit_log (ts, request_id, interface, key_id, team, tool, query, outcome, result_count, latency_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
  }

  /**
   * @param {AuditEntry} entry
   * @returns {void}
   */
  record(entry) {
    const query = entry.query === null ? null : redactSecrets(entry.query).slice(0, MAX_QUERY_LENGTH);
    this.insert.run(
      new Date().toISOString(),
      entry.requestId,
      entry.interface,
      entry.keyId,
      entry.team,
      entry.tool,
      query,
      entry.outcome,
      entry.resultCount,
      Math.round(entry.latencyMs),
    );
  }
}
