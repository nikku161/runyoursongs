/**
 * Async, Postgres-backed versions of the CLI engine's SQLite caches.
 *
 * The CLI (src/bpm/cache.ts, src/vibe/vibeCache.ts, src/tags/tagCache.ts) keeps its
 * synchronous node:sqlite caches untouched; this is the parallel layer the web app
 * uses, seeded from that sqlite file (see seed-caches.ts). The Vibe union is imported
 * from the engine so the two can never drift.
 *
 * Batch getters (getCachedBpms / getCachedVibes) matter: Neon's HTTP driver does one
 * round-trip per query, so fetching a few hundred tracks one-by-one would be painfully
 * slow — a single `= ANY($ids)` query is the difference between ~1 request and ~300.
 */
import { getSql } from "./db";
import { VIBES, type Vibe, type VibeVerdict } from "../vibe/types";

export type BpmSource = "reccobeats" | "getsongbpm" | "manual";

export interface CachedBpm {
  spotifyId: string;
  bpm: number | null;
  source: BpmSource | null;
  energy: number | null;
  valence: number | null;
  danceability: number | null;
  acousticness: number | null;
  speechiness: number | null;
}

interface BpmRow {
  spotify_id: string;
  bpm: number | null;
  source: string | null;
  energy: number | null;
  valence: number | null;
  danceability: number | null;
  acousticness: number | null;
  speechiness: number | null;
}

function rowToBpm(row: BpmRow): CachedBpm {
  return {
    spotifyId: row.spotify_id,
    bpm: row.bpm,
    source: row.source as BpmSource | null,
    energy: row.energy,
    valence: row.valence,
    danceability: row.danceability,
    acousticness: row.acousticness,
    speechiness: row.speechiness,
  };
}

// ─────────────────────────────── BPM ───────────────────────────────

export async function getCachedBpm(spotifyId: string): Promise<CachedBpm | null> {
  const sql = getSql();
  const rows = (await sql`
    SELECT spotify_id, bpm, source, energy, valence, danceability, acousticness, speechiness
    FROM bpm_cache WHERE spotify_id = ${spotifyId}
  `) as BpmRow[];
  return rows[0] ? rowToBpm(rows[0]) : null;
}

export async function getCachedBpms(ids: string[]): Promise<Map<string, CachedBpm>> {
  const out = new Map<string, CachedBpm>();
  if (ids.length === 0) return out;
  const sql = getSql();
  const rows = (await sql`
    SELECT spotify_id, bpm, source, energy, valence, danceability, acousticness, speechiness
    FROM bpm_cache WHERE spotify_id = ANY(${ids})
  `) as BpmRow[];
  for (const r of rows) out.set(r.spotify_id, rowToBpm(r));
  return out;
}

export async function putCachedBpm(
  spotifyId: string,
  bpm: number | null,
  source: BpmSource | null,
  energy: number | null = null,
  valence: number | null = null,
  danceability: number | null = null,
  acousticness: number | null = null,
  speechiness: number | null = null,
): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO bpm_cache
      (spotify_id, bpm, source, energy, valence, danceability, acousticness, speechiness, resolved_at)
    VALUES (${spotifyId}, ${bpm}, ${source}, ${energy}, ${valence}, ${danceability}, ${acousticness}, ${speechiness}, ${Date.now()})
    ON CONFLICT (spotify_id) DO UPDATE SET
      bpm = EXCLUDED.bpm, source = EXCLUDED.source, energy = EXCLUDED.energy,
      valence = EXCLUDED.valence, danceability = EXCLUDED.danceability,
      acousticness = EXCLUDED.acousticness, speechiness = EXCLUDED.speechiness,
      resolved_at = EXCLUDED.resolved_at
  `;
}

// ─────────────────────────────── Vibe ───────────────────────────────

function isVibe(value: string): value is Vibe {
  return (VIBES as readonly string[]).includes(value);
}

export async function getCachedVibe(spotifyId: string): Promise<VibeVerdict | undefined> {
  const sql = getSql();
  const rows = (await sql`
    SELECT vibe, run_worthiness FROM vibe_cache WHERE spotify_id = ${spotifyId}
  `) as { vibe: string; run_worthiness: number }[];
  const row = rows[0];
  if (!row || !isVibe(row.vibe)) return undefined;
  return { vibe: row.vibe, runWorthiness: row.run_worthiness };
}

export async function getCachedVibes(ids: string[]): Promise<Map<string, VibeVerdict>> {
  const out = new Map<string, VibeVerdict>();
  if (ids.length === 0) return out;
  const sql = getSql();
  const rows = (await sql`
    SELECT spotify_id, vibe, run_worthiness FROM vibe_cache WHERE spotify_id = ANY(${ids})
  `) as { spotify_id: string; vibe: string; run_worthiness: number }[];
  for (const r of rows) {
    if (isVibe(r.vibe)) out.set(r.spotify_id, { vibe: r.vibe, runWorthiness: r.run_worthiness });
  }
  return out;
}

export async function putCachedVibe(spotifyId: string, verdict: VibeVerdict): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO vibe_cache (spotify_id, vibe, run_worthiness, resolved_at)
    VALUES (${spotifyId}, ${verdict.vibe}, ${verdict.runWorthiness}, ${Date.now()})
    ON CONFLICT (spotify_id) DO UPDATE SET
      vibe = EXCLUDED.vibe, run_worthiness = EXCLUDED.run_worthiness, resolved_at = EXCLUDED.resolved_at
  `;
}

export async function cachedVibeCount(): Promise<number> {
  const sql = getSql();
  const rows = (await sql`SELECT COUNT(*)::int AS n FROM vibe_cache`) as { n: number }[];
  return rows[0]?.n ?? 0;
}

// ─────────────────────────────── Tags (genre + mood) ───────────────────────────────

/** undefined = never looked up; null = looked up, no genre found. */
export async function getCachedTag(key: string): Promise<string | null | undefined> {
  const sql = getSql();
  const rows = (await sql`SELECT genre FROM tag_cache WHERE cache_key = ${key}`) as {
    genre: string | null;
  }[];
  return rows[0] ? rows[0].genre : undefined;
}

export async function putCachedTag(key: string, genre: string | null): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO tag_cache (cache_key, genre, resolved_at)
    VALUES (${key}, ${genre}, ${Date.now()})
    ON CONFLICT (cache_key) DO UPDATE SET genre = EXCLUDED.genre, resolved_at = EXCLUDED.resolved_at
  `;
}

/**
 * Batch genre lookup keyed by track id (cache_key "track:<id>"). A track present in the
 * returned map was looked up (value may be null = no genre found); a track absent was
 * never looked up — the caller uses `.has(id)` to tell those apart.
 */
export async function getCachedGenres(ids: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  if (ids.length === 0) return out;
  const sql = getSql();
  const keys = ids.map((id) => `track:${id}`);
  const rows = (await sql`
    SELECT cache_key, genre FROM tag_cache WHERE cache_key = ANY(${keys})
  `) as { cache_key: string; genre: string | null }[];
  for (const r of rows) out.set(r.cache_key.slice("track:".length), r.genre);
  return out;
}

/** undefined = not attempted (NULL); an empty array is stored/returned as [] when attempted. */
export async function getCachedMoodTags(key: string): Promise<string[] | undefined> {
  const sql = getSql();
  const rows = (await sql`SELECT mood_tags FROM tag_cache WHERE cache_key = ${key}`) as {
    mood_tags: string | null;
  }[];
  const row = rows[0];
  if (!row || row.mood_tags === null) return undefined;
  return JSON.parse(row.mood_tags) as string[];
}

export async function putCachedMoodTags(key: string, tags: string[]): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO tag_cache (cache_key, mood_tags, resolved_at)
    VALUES (${key}, ${JSON.stringify(tags)}, ${Date.now()})
    ON CONFLICT (cache_key) DO UPDATE SET mood_tags = EXCLUDED.mood_tags, resolved_at = EXCLUDED.resolved_at
  `;
}

// ─────────────────────────────── Per-user feedback ───────────────────────────────

export async function recordSkip(userId: string, spotifyId: string, runId: number): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO track_feedback (user_id, spotify_id, skips, completes, last_run_id, updated_at)
    VALUES (${userId}, ${spotifyId}, 1, 0, ${runId}, ${Date.now()})
    ON CONFLICT (user_id, spotify_id) DO UPDATE SET
      skips = track_feedback.skips + 1, last_run_id = EXCLUDED.last_run_id, updated_at = EXCLUDED.updated_at
  `;
}

export async function recordComplete(userId: string, spotifyId: string, runId: number): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO track_feedback (user_id, spotify_id, skips, completes, last_run_id, updated_at)
    VALUES (${userId}, ${spotifyId}, 0, 1, ${runId}, ${Date.now()})
    ON CONFLICT (user_id, spotify_id) DO UPDATE SET
      completes = track_feedback.completes + 1, last_run_id = EXCLUDED.last_run_id, updated_at = EXCLUDED.updated_at
  `;
}

export async function isRunProcessed(userId: string, runId: number): Promise<boolean> {
  const sql = getSql();
  const rows = await sql`SELECT 1 FROM processed_runs WHERE user_id = ${userId} AND run_id = ${runId} LIMIT 1`;
  return rows.length > 0;
}

export async function markRunProcessed(userId: string, runId: number): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO processed_runs (user_id, run_id, processed_at)
    VALUES (${userId}, ${runId}, ${Date.now()})
    ON CONFLICT (user_id, run_id) DO NOTHING
  `;
}

/**
 * A -1..+1 preference signal per track for the matcher, for one user.
 * +1 = always completed, -1 = always skipped, 0 = unknown. A prior of 1 keeps a
 * single skip from nuking a track forever. Mirrors the CLI's loadFeedbackScores.
 */
export async function loadFeedbackScores(userId: string): Promise<Map<string, number>> {
  const sql = getSql();
  const rows = (await sql`
    SELECT spotify_id, skips, completes FROM track_feedback WHERE user_id = ${userId}
  `) as { spotify_id: string; skips: number; completes: number }[];
  const scores = new Map<string, number>();
  const PRIOR = 1;
  for (const r of rows) {
    const total = r.skips + r.completes + PRIOR;
    scores.set(r.spotify_id, (r.completes - r.skips) / total);
  }
  return scores;
}
