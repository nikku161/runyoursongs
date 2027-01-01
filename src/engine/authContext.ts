import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Per-request auth for server-side (web) reuse of the engine.
 *
 * The CLI leaves this unset, so getAccessToken() falls back to its file-based tokens.
 * The web app wraps each request in runWithEngineAuth({ spotifyToken, stravaToken }) so
 * the same client code authenticates as the logged-in user — concurrency-safely, since
 * AsyncLocalStorage keeps a separate store per async context (unlike a shared global,
 * which would let overlapping requests clobber each other's token).
 */
export interface EngineAuth {
  spotifyToken?: string;
  stravaToken?: string;
}

export const engineAuth = new AsyncLocalStorage<EngineAuth>();

export function runWithEngineAuth<T>(auth: EngineAuth, fn: () => Promise<T>): Promise<T> {
  return engineAuth.run(auth, fn);
}
