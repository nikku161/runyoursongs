/**
 * Post-run learning loop. For each recent Strava run not yet processed, look at what was
 * actually played during the run window and record which playlist-eligible tracks got
 * skipped vs listened through. Those skips quietly demote tracks in future generations.
 *
 * Run this after a run (while the plays are still within Spotify's last-50 history):
 *   npm run learn
 */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fetchRecentRuns } from "../strava/activities.ts";
import { fetchRecentlyPlayed, classifyPlays } from "../spotify/recentlyPlayed.ts";
import {
  recordSkip,
  recordComplete,
  isRunProcessed,
  markRunProcessed,
  loadFeedbackScores,
} from "../engine/feedback.ts";
import type { LibraryTrack } from "../engine/libraryTrack.ts";

// Only credit/penalise tracks that are actually in the library — a run soundtracked by
// something outside it tells us nothing about our own picks.
const libraryFile = path.resolve(import.meta.dirname, "..", "..", "library-with-bpm.json");
const libraryIds = existsSync(libraryFile)
  ? new Set((JSON.parse(readFileSync(libraryFile, "utf8")) as LibraryTrack[]).map((t) => t.id))
  : new Set<string>();

console.log("Fetching recent runs and play history...");
const runs = await fetchRecentRuns(2); // last 2 weeks is plenty; older plays are gone from history anyway
const plays = await fetchRecentlyPlayed();

if (plays.length === 0) {
  console.log("No recent play history available. Play a generated playlist during a run, then run this soon after.");
  process.exit(0);
}

const historyStart = plays[0].playedAt;
let processedAny = false;

for (const run of runs) {
  if (isRunProcessed(run.id)) continue;

  const runStart = new Date(run.startDate).getTime();
  const runEnd = runStart + run.movingTimeSec * 1000;

  // Skip runs that finished before our play history begins — we simply can't see them.
  if (runEnd < historyStart) continue;

  const outcomes = classifyPlays(plays, runStart, runEnd).filter((o) => libraryIds.has(o.trackId));
  if (outcomes.length === 0) continue;

  let skips = 0;
  let completes = 0;
  for (const o of outcomes) {
    if (o.skipped) {
      recordSkip(o.trackId, run.id);
      skips++;
    } else {
      recordComplete(o.trackId, run.id);
      completes++;
    }
  }
  markRunProcessed(run.id);
  processedAny = true;
  console.log(
    `Run "${run.name}" (${new Date(run.startDate).toLocaleDateString()}): ${completes} kept, ${skips} skipped.`,
  );
}

if (!processedAny) {
  console.log(
    "\nNothing new to learn from — either no runs overlap your recent play history, or " +
      "they've already been processed. Make sure you played a generated playlist during a run.",
  );
} else {
  const scores = loadFeedbackScores();
  const demoted = [...scores.entries()].filter(([, s]) => s < 0).length;
  const promoted = [...scores.entries()].filter(([, s]) => s > 0).length;
  console.log(`\nLearned preferences for ${scores.size} tracks (${promoted} favoured, ${demoted} demoted).`);
  console.log("Future playlists will lean toward what you kept and away from what you skipped.");
}
