/**
 * Auth constants with no Node runtime dependencies, safe to import from the
 * proxy (which may run outside the Node.js runtime).
 */

export const SESSION_COOKIE = "pos_session";

/** Default session lifetime: 7 days, in seconds. */
export const DEFAULT_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
