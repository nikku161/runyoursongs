/**
 * Short-lived cache for the runner card.
 *
 * Strava allows roughly 100 requests per 15 minutes and 1,000 per day, and building a card costs
 * 2+ calls because fetchRecentRuns paginates. The card renders on every homepage load once Strava
 * is connected, so uncached that caps the whole site at a few hundred page views a day.
 *
 * Best-effort by design: serverless instances come and go, so a miss just costs what an uncached
 * request costs today. Keyed by userId and only ever served back to that same session, so it
 * cannot leak one runner's card to another.
 *
 * Lives here rather than in the route because Next only permits a fixed set of exports from a
 * route module (GET, runtime, and friends); exporting a helper from one is a type error.
 */

export const CARD_TTL_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 500;

const cache = new Map<string, { at: number; body: unknown }>();

/** Browser-side half of the caching: a reload or back-navigation never reaches the server. */
export const CARD_CACHE_HEADERS = {
  "Cache-Control": `private, max-age=${CARD_TTL_MS / 1000}`,
};

export function readCardCache(userId: string): unknown | null {
  const hit = cache.get(userId);
  if (!hit) return null;
  if (Date.now() - hit.at >= CARD_TTL_MS) {
    cache.delete(userId);
    return null;
  }
  return hit.body;
}

export function writeCardCache(userId: string, body: unknown): void {
  // Bound it: a long-lived instance shouldn't accumulate entries forever.
  if (cache.size >= MAX_ENTRIES) {
    for (const [k, v] of cache) {
      if (Date.now() - v.at >= CARD_TTL_MS) cache.delete(k);
    }
    if (cache.size >= MAX_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
  }
  cache.set(userId, { at: Date.now(), body });
}

/** Drop a runner's cached card, so a freshly generated avatar shows up immediately. */
export function invalidateCardCache(userId: string): void {
  cache.delete(userId);
}
