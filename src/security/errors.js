/**
 * The one reply used when nothing is found, a document is restricted, or an id does not exist.
 * Keeping a single text, shape, and status means a restricted document looks exactly like a missing one.
 */
export const NOT_FOUND_MESSAGE = "I don't know.";

export const NOT_FOUND_HTTP_STATUS = 404;

/**
 * Builds the generic not-found result. A fresh object is returned each time so callers cannot mutate a shared one.
 * @returns {{ status: 'not_found', message: string }}
 */
export function notFound() {
  return { status: 'not_found', message: NOT_FOUND_MESSAGE };
}

export const UNAUTHORIZED_MESSAGE = 'Authentication required.';

export const UNAUTHORIZED_HTTP_STATUS = 401;

/**
 * Raised when auth is missing or invalid (unknown team, or missing, unknown, or revoked API key). Same message in all cases.
 */
export class AuthenticationError extends Error {
  constructor() {
    super(UNAUTHORIZED_MESSAGE);
    this.name = 'AuthenticationError';
  }
}
