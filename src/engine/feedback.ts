import { DatabaseSync } from "node:sqlite";
import { config } from "../config.ts";

/**
 * Behavioural feedback: how the runner actually reacted to each track during real runs.
 * Skips and completes accumulate over time, and the ratio quietly nudges future
 * scoring — no ratings, no UI, the playlists just get more like what the runner keeps.
 */
const db = new DatabaseSync(config.dbFile);
db.exec(`
  CREATE TABLE IF NOT EXISTS track_feedback (
    spotify_id TEXT PRIMARY KEY,
    skips INTEGER NOT NULL DEFAULT 0,
    completes INTEGER NOT NULL DEFAULT 0,
    last_run_id INTEGER,
    updated_at INTEGER NOT NULL
  )
`);
// Which Strava runs we've already processed, so re-running the learner is idempotent.
db.exec(`
  CREATE TABLE IF NOT EXISTS processed_runs (
    run_id INTEGER PRIMARY KEY,
    processed_at INTEGER NOT NULL
  )
`);

const getStmt = db.prepare("SELECT skips, completes FROM track_feedback WHERE spotify_id = ?");
const bumpSkipStmt = db.prepare(`
  INSERT INTO track_feedback (spotify_id, skips, completes, last_run_id, updated_at)
  VALUES (?, 1, 0, ?, ?)
  ON CONFLICT(spotify_id) DO UPDATE SET skips = skips + 1, last_run_id = excluded.last_run_id, updated_at = excluded.updated_at
`);
const bumpCompleteStmt = db.prepare(`
  INSERT INTO track_feedback (spotify_id, skips, completes, last_run_id, updated_at)
  VALUES (?, 0, 1, ?, ?)
  ON CONFLICT(spotify_id) DO UPDATE SET completes = completes + 1, last_run_id = excluded.last_run_id, updated_at = excluded.updated_at
`);
const runProcessedStmt = db.prepare("SELECT 1 FROM processed_runs WHERE run_id = ?");
const markRunStmt = db.prepare("INSERT OR IGNORE INTO processed_runs (run_id, processed_at) VALUES (?, ?)");
const allFeedbackStmt = db.prepare("SELECT spotify_id, skips, completes FROM track_feedback");

export function recordSkip(spotifyId: string, runId: number): void {
  bumpSkipStmt.run(spotifyId, runId, Date.now());
}

export function recordComplete(spotifyId: string, runId: number): void {
  bumpCompleteStmt.run(spotifyId, runId, Date.now());
}

export function isRunProcessed(runId: number): boolean {
  return runProcessedStmt.get(runId) !== undefined;
}

export function markRunProcessed(runId: number): void {
  markRunStmt.run(runId, Date.now());
}

/**
 * A -1..+1 preference signal per track for the matcher.
 *  +1 = always listened through, -1 = always skipped, 0 = unknown / balanced.
 * Uses a small prior so a single skip doesn't nuke a track forever.
 */
export function loadFeedbackScores(): Map<string, number> {
  const rows = allFeedbackStmt.all() as { spotify_id: string; skips: number; completes: number }[];
  const scores = new Map<string, number>();
  const PRIOR = 1; // one phantom neutral observation, so n=1 events aren't absolute
  for (const r of rows) {
    const total = r.skips + r.completes + PRIOR;
    // completes push positive, skips push negative; prior sits at 0.
    scores.set(r.spotify_id, (r.completes - r.skips) / total);
  }
  return scores;
}
