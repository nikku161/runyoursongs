import { DatabaseSync } from "node:sqlite";
import { config } from "../config.ts";

export type BpmSource = "reccobeats" | "getsongbpm" | "manual";

export interface CachedBpm {
  spotifyId: string;
  bpm: number | null; // null = we tried everything and failed (negative cache)
  source: BpmSource | null;
  /** 0-1 mood/production fields — null when the source (e.g. GetSongBPM) doesn't provide them. */
  energy: number | null;
  valence: number | null;
  danceability: number | null;
  acousticness: number | null;
  speechiness: number | null;
}

const MOOD_COLUMNS = ["energy", "valence", "danceability", "acousticness", "speechiness"] as const;

const db = new DatabaseSync(config.dbFile);
db.exec(`
  CREATE TABLE IF NOT EXISTS bpm_cache (
    spotify_id TEXT PRIMARY KEY,
    bpm REAL,
    source TEXT,
    energy REAL,
    valence REAL,
    danceability REAL,
    acousticness REAL,
    speechiness REAL,
    resolved_at INTEGER NOT NULL
  )
`);
// Migration for caches created before these columns existed.
const existingColumns = (db.prepare("PRAGMA table_info(bpm_cache)").all() as { name: string }[]).map(
  (c) => c.name,
);
for (const col of MOOD_COLUMNS) {
  if (!existingColumns.includes(col)) db.exec(`ALTER TABLE bpm_cache ADD COLUMN ${col} REAL`);
}

const getStmt = db.prepare(
  "SELECT spotify_id, bpm, source, energy, valence, danceability, acousticness, speechiness FROM bpm_cache WHERE spotify_id = ?",
);
const putStmt = db.prepare(
  `INSERT OR REPLACE INTO bpm_cache
   (spotify_id, bpm, source, energy, valence, danceability, acousticness, speechiness, resolved_at)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
);

interface CachedRow {
  spotify_id: string;
  bpm: number | null;
  source: string | null;
  energy: number | null;
  valence: number | null;
  danceability: number | null;
  acousticness: number | null;
  speechiness: number | null;
}

export function getCached(spotifyId: string): CachedBpm | null {
  const row = getStmt.get(spotifyId) as CachedRow | undefined;
  if (!row) return null;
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

export function putCached(
  spotifyId: string,
  bpm: number | null,
  source: BpmSource | null,
  energy: number | null = null,
  valence: number | null = null,
  danceability: number | null = null,
  acousticness: number | null = null,
  speechiness: number | null = null,
): void {
  putStmt.run(spotifyId, bpm, source, energy, valence, danceability, acousticness, speechiness, Date.now());
}
