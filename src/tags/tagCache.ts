import { DatabaseSync } from "node:sqlite";
import { config } from "../config.ts";

/**
 * Generic permanent cache for genre (iTunes) and mood tags (Last.fm) lookups, keyed by
 * an arbitrary string ("track:<spotifyId>" or "artist:<lowercased name>"). Same db file
 * as bpm_cache, separate table — neither genre nor tags change, same "cache forever"
 * logic as BPM. Genre and tags are upserted independently so writing one never wipes
 * the other out.
 */
const db = new DatabaseSync(config.dbFile);
db.exec(`
  CREATE TABLE IF NOT EXISTS tag_cache (
    cache_key TEXT PRIMARY KEY,
    genre TEXT,
    mood_tags TEXT,
    resolved_at INTEGER NOT NULL
  )
`);
const existingColumns = (db.prepare("PRAGMA table_info(tag_cache)").all() as { name: string }[]).map(
  (c) => c.name,
);
if (!existingColumns.includes("mood_tags")) db.exec("ALTER TABLE tag_cache ADD COLUMN mood_tags TEXT");

const getGenreStmt = db.prepare("SELECT genre FROM tag_cache WHERE cache_key = ?");
const getTagsStmt = db.prepare("SELECT mood_tags FROM tag_cache WHERE cache_key = ?");
const upsertGenreStmt = db.prepare(`
  INSERT INTO tag_cache (cache_key, genre, resolved_at) VALUES (?, ?, ?)
  ON CONFLICT(cache_key) DO UPDATE SET genre = excluded.genre, resolved_at = excluded.resolved_at
`);
const upsertTagsStmt = db.prepare(`
  INSERT INTO tag_cache (cache_key, mood_tags, resolved_at) VALUES (?, ?, ?)
  ON CONFLICT(cache_key) DO UPDATE SET mood_tags = excluded.mood_tags, resolved_at = excluded.resolved_at
`);

/** Returns undefined if never looked up, null if looked up but no genre found. */
export function getCachedTag(key: string): string | null | undefined {
  const row = getGenreStmt.get(key) as { genre: string | null } | undefined;
  return row ? row.genre : undefined;
}

export function putCachedTag(key: string, genre: string | null): void {
  upsertGenreStmt.run(key, genre, Date.now());
}

/**
 * Returns undefined if never looked up (including when a row exists from a genre
 * lookup but tags haven't been fetched yet — NULL always means "not attempted", never
 * "attempted, found nothing"; that case is stored as the empty-array string "[]").
 */
export function getCachedMoodTags(key: string): string[] | undefined {
  const row = getTagsStmt.get(key) as { mood_tags: string | null } | undefined;
  if (!row || row.mood_tags === null) return undefined;
  return JSON.parse(row.mood_tags) as string[];
}

export function putCachedMoodTags(key: string, tags: string[]): void {
  upsertTagsStmt.run(key, JSON.stringify(tags), Date.now());
}
