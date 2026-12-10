/**
 * The single place that decides which document teams a caller may read: their own team plus company-wide "all".
 * Nothing outside this function chooses teams; its input is always a server-built AuthContext
 * (from X-Team / MCP_TEAM).
 * @param {import('./apiKeys.js').AuthContext} authContext
 * @returns {string[]}
 */
export function allowedTeams(authContext) {
  return [authContext.team, 'all'];
}

/**
 * Throws unless the value is an AuthContext built by the server at the auth boundary.
 * @param {unknown} value
 * @returns {void}
 */
export function assertAuthContext(value) {
  const valid =
    typeof value === 'object' &&
    value !== null &&
    typeof value.team === 'string' &&
    typeof value.keyId === 'string';
  if (!valid) {
    throw new TypeError('A server-built AuthContext is required');
  }
}
