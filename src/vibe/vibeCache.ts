import { DatabaseSync } from "node:sqlite";
import { config } from "../config.ts";
import { VIBES, type Vibe, type VibeVerdict } from "./types.ts";

/** Permanent cache — a song's semantic character never changes. Same db file as the rest. */
const db = new DatabaseSync(config.dbFile);
db.exec(`
  CREATE TABLE IF NOT EXISTS vibe_cache (
    spotify_id TEXT PRIMARY KEY,
    vibe TEXT NOT NULL,
    run_worthiness REAL NOT NULL,
    resolved_at INTEGER NOT NULL
  )
`);

const getStmt = db.prepare("SELECT vibe, run_worthiness FROM vibe_cache WHERE spotify_id = ?");
const putStmt = db.prepare(
  "INSERT OR REPLACE INTO vibe_cache (spotify_id, vibe, run_worthiness, resolved_at) VALUES (?, ?, ?, ?)",
);
const countStmt = db.prepare("SELECT COUNT(*) AS n FROM vibe_cache");

function isVibe(value: string): value is Vibe {
  return (VIBES as readonly string[]).includes(value);
}

export function getCachedVibe(spotifyId: string): VibeVerdict | undefined {
  const row = getStmt.get(spotifyId) as { vibe: string; run_worthiness: number } | undefined;
  if (!row || !isVibe(row.vibe)) return undefined;
  return { vibe: row.vibe, runWorthiness: row.run_worthiness };
}

export function putCachedVibe(spotifyId: string, verdict: VibeVerdict): void {
  putStmt.run(spotifyId, verdict.vibe, verdict.runWorthiness, Date.now());
}

export function cachedVibeCount(): number {
  return (countStmt.get() as { n: number }).n;
}
