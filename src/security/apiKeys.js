import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { AuthenticationError } from './errors.js';

export const KEY_TEAMS = Object.freeze(['hr', 'finance', 'general']);

const KEY_PREFIX = 'ska_';

/**
 * @typedef {{ team: 'hr' | 'finance' | 'general', keyId: string }} AuthContext
 */

/**
 * @param {string} rawKey
 * @returns {string}
 */
export function hashKey(rawKey) {
  return createHash('sha256').update(rawKey).digest('hex');
}

/**
 * Creates a new API key for a team. Only the hash is stored; the raw key is returned once to the caller.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} team
 * @returns {{ rawKey: string, keyId: string, team: string }}
 */
export function issueKey(db, team) {
  if (!KEY_TEAMS.includes(team)) {
    throw new Error(`Unknown team "${team}". Use one of: ${KEY_TEAMS.join(', ')}`);
  }
  const rawKey = `${KEY_PREFIX}${randomBytes(32).toString('base64url')}`;
  const keyId = `k_${randomBytes(4).toString('hex')}`;
  db.prepare(
    "INSERT INTO api_keys (key_id, team, key_hash, status, created_at) VALUES (?, ?, ?, 'active', ?)",
  ).run(keyId, team, hashKey(rawKey), new Date().toISOString());
  return { rawKey, keyId, team };
}

/**
 * Marks a key as revoked. Revoked keys fail authentication the same way unknown keys do.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} keyId
 * @returns {boolean} true if an active key was revoked
 */
export function revokeKey(db, keyId) {
  const result = db
    .prepare("UPDATE api_keys SET status = 'revoked', revoked_at = ? WHERE key_id = ? AND status = 'active'")
    .run(new Date().toISOString(), keyId);
  return Number(result.changes) > 0;
}

/**
 * Builds an AuthContext from an explicit team header or MCP_TEAM (assessment/demo path).
 * @param {unknown} team
 * @returns {AuthContext}
 */
export function authenticateTeam(team) {
  if (typeof team !== 'string') {
    throw new AuthenticationError();
  }
  const normalized = team.trim().toLowerCase();
  if (!KEY_TEAMS.includes(normalized)) {
    throw new AuthenticationError();
  }
  return { team: normalized, keyId: `team:${normalized}` };
}

/**
 * Reads the caller team from `X-Team` when present.
 * @param {Record<string, string | string[] | undefined>} headers Lower-case header names.
 * @returns {string | undefined}
 */
export function extractTeamFromHeaders(headers) {
  const direct = headers['x-team'];
  if (typeof direct === 'string') {
    return direct;
  }
  return undefined;
}

/**
 * Resolves identity from `X-Team` only. Team is never read from the request body.
 * @param {Record<string, string | string[] | undefined>} headers Lower-case header names.
 * @returns {AuthContext}
 */
export function resolveAuth(headers) {
  const teamHeader = extractTeamFromHeaders(headers);
  if (teamHeader !== undefined) {
    return authenticateTeam(teamHeader);
  }
  throw new AuthenticationError();
}

/**
 * MCP stdio auth from `MCP_TEAM` only (matches the web UI role tabs).
 * @returns {AuthContext}
 */
export function resolveMcpAuth() {
  const envTeam = process.env.MCP_TEAM;
  if (typeof envTeam === 'string' && envTeam.trim().length > 0) {
    return authenticateTeam(envTeam);
  }
  throw new AuthenticationError();
}

/**
 * Resolves a raw API key to the caller's identity via the api_keys store.
 * Missing, malformed, unknown, and revoked keys all raise the same AuthenticationError.
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {unknown} rawKey
 * @returns {AuthContext}
 */
export function authenticate(db, rawKey) {
  if (typeof rawKey !== 'string' || rawKey.length === 0 || rawKey.length > 200) {
    throw new AuthenticationError();
  }
  const presented = hashKey(rawKey);
  const row = db.prepare('SELECT key_id, team, key_hash, status FROM api_keys WHERE key_hash = ?').get(presented);
  if (!row) {
    throw new AuthenticationError();
  }
  const stored = Buffer.from(row.key_hash, 'hex');
  const candidate = Buffer.from(presented, 'hex');
  if (stored.length !== candidate.length || !timingSafeEqual(stored, candidate) || row.status !== 'active') {
    throw new AuthenticationError();
  }
  return { team: row.team, keyId: row.key_id };
}

/**
 * Reads the API key from a request's headers: `X-API-Key`, or `Authorization: Bearer <key>`.
 * @param {Record<string, string | string[] | undefined>} headers Lower-case header names.
 * @returns {string | undefined}
 */
export function extractKeyFromHeaders(headers) {
  const direct = headers['x-api-key'];
  if (typeof direct === 'string') {
    return direct;
  }
  const authorization = headers.authorization;
  if (typeof authorization === 'string' && authorization.startsWith('Bearer ')) {
    return authorization.slice('Bearer '.length);
  }
  return undefined;
}
