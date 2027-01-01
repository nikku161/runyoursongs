/**
 * Generates a real Spotify playlist matched to a run type's personalised BPM range,
 * the runner's own taste, and each song's semantic vibe.
 * Usage: npm run generate -- <easy|long|tempo|intervals> [minutes]
 */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { DEFAULT_RUN_TYPES, bpmMatchesCadence, type RunType } from "../engine/runTypes.ts";
import { selectTracksForRun, type ScoringContext } from "../engine/matcher.ts";
import { orderAsJourney } from "../engine/arc.ts";
import { deriveTasteBounds } from "../engine/curation.ts";
import { createOrUpdatePlaylist } from "../spotify/playlist.ts";
import type { LibraryTrack } from "../engine/libraryTrack.ts";
import { fetchRecentRuns } from "../strava/activities.ts";
import { buildProfile, personaliseRunTypes } from "../engine/profile.ts";
import { fetchFavourites } from "../spotify/favourites.ts";
import { resolveVibes } from "../vibe/classify.ts";
import { loadFeedbackScores } from "../engine/feedback.ts";

const DEFAULT_MINUTES: Record<string, number> = { easy: 35, long: 75, tempo: 30, intervals: 25 };

const runTypeKey = process.argv[2];
const validKeys = DEFAULT_RUN_TYPES.map((rt) => rt.key);
if (!runTypeKey || !validKeys.includes(runTypeKey)) {
  console.error(`Usage: npm run generate -- <${validKeys.join("|")}> [minutes]`);
  process.exit(1);
}

const minutes = process.argv[3] ? Number(process.argv[3]) : DEFAULT_MINUTES[runTypeKey];

const libraryFile = path.resolve(import.meta.dirname, "..", "..", "library-with-bpm.json");
if (!existsSync(libraryFile)) {
  console.error("library-with-bpm.json not found — run `npm run spike` first.");
  process.exit(1);
}
const library: LibraryTrack[] = JSON.parse(readFileSync(libraryFile, "utf8"));

console.log("Fetching Strava profile to personalise BPM targets...");
let runTypes: RunType[] = DEFAULT_RUN_TYPES;
try {
  const runs = await fetchRecentRuns(12);
  if (runs.length > 0) runTypes = personaliseRunTypes(buildProfile(runs, 12));
  else console.log("  No recent Strava runs found; using generic defaults.");
} catch (err) {
  console.log(
    `  Could not fetch Strava profile (${err instanceof Error ? err.message : err}); using generic defaults.`,
  );
}

console.log("Fetching your most-played tracks...");
let favouriteAffinity = new Map<string, number>();
try {
  const favourites = await fetchFavourites();
  favouriteAffinity = favourites.affinity;
  console.log(`  ${favouriteAffinity.size} tracks in your listening history.`);
} catch (err) {
  console.log(`  Could not fetch favourites (${err instanceof Error ? err.message : err}).`);
}

const tasteBounds = deriveTasteBounds(library);
if (tasteBounds.sampleSize > 0) {
  console.log(
    `Learned from ${tasteBounds.sampleSize} tracks in your own run/gym playlists` +
      (tasteBounds.acousticnessMax !== null
        ? ` — acousticness cap for hard sessions: ${tasteBounds.acousticnessMax.toFixed(2)}`
        : ""),
  );
}

const runType = runTypes.find((rt) => rt.key === runTypeKey)!;

console.log("Resolving song vibes...");
// Only classify tracks whose tempo can actually match some run cadence — everything else is
// filtered out before vibe is ever consulted. Vibe is derived from each track's audio features
// (ReccoBeats), so the full track rows are passed through with their mood fields intact.
const eligibleForVibe = library.filter(
  (t) => t.bpm !== null && runTypes.some((rt) => bpmMatchesCadence(t.bpm!, rt.cadenceMin, rt.cadenceMax)),
);
const vibes = resolveVibes(eligibleForVibe);
console.log(`  ${vibes.size} of ${eligibleForVibe.length} run-eligible tracks have a semantic vibe.`);

const feedbackScores = loadFeedbackScores();
if (feedbackScores.size > 0) {
  const demoted = [...feedbackScores.values()].filter((s) => s < 0).length;
  console.log(`Applying learned feedback from past runs (${feedbackScores.size} tracks, ${demoted} demoted).`);
}

const ctx: ScoringContext = { favouriteAffinity, vibes, tasteBounds, feedbackScores };

console.log(
  `\nTarget: ${runType.label} — ${runType.cadenceMin}-${runType.cadenceMax} spm, ~${minutes} min\n`,
);

const selected = selectTracksForRun(library, runType, minutes, ctx);
if (selected.length === 0) {
  console.error("No matching tracks found. Run `npm run spike` again or widen your library.");
  process.exit(1);
}

const favouriteIds = new Set(selected.filter((s) => s.favouriteScore > 0).map((s) => s.track.id));
const ordered = orderAsJourney(selected, runType, favouriteIds, vibes);

const totalMin = Math.round(ordered.reduce((sum, s) => sum + s.track.durationMs, 0) / 60000);
console.log(`Selected ${ordered.length} tracks (~${totalMin} min), in run order:`);
for (const s of ordered) {
  const t = s.track;
  const verdict = vibes.get(t.id);
  const vibeLabel = verdict ? `${verdict.vibe} ${verdict.runWorthiness}/10` : "vibe unknown";
  const marks = [
    s.favouriteScore > 0 ? "★fav" : "",
    s.curatedScore === 1 ? "✓your-run-playlist" : "",
  ]
    .filter(Boolean)
    .join(" ");
  console.log(
    `  - ${t.name} — ${t.artist}\n      ${Math.round(t.bpm!)} BPM · ${vibeLabel} · ${t.genre ?? "genre unknown"} · score ${s.score.toFixed(2)} ${marks}`,
  );
}

const favCount = ordered.filter((s) => s.favouriteScore > 0).length;
const curatedCount = ordered.filter((s) => s.curatedScore === 1).length;
const avgCadenceFit = ordered.reduce((sum, s) => sum + s.cadenceScore, 0) / ordered.length;
const dominantGenre = ordered.find((s) => s.track.genre)?.track.genre ?? null;

const playlistName = `${runType.label} (Auto)`;
const description = [
  `Built for your ${runType.label.toLowerCase()}: ${runType.cadenceMin}-${runType.cadenceMax} spm (${Math.round(avgCadenceFit * 100)}% cadence fit).`,
  favCount > 0 ? `${favCount} of your most-played songs.` : "",
  curatedCount > 0 ? `${curatedCount} from your own run playlists.` : "",
  dominantGenre ? `Mostly ${dominantGenre}.` : "",
  `${ordered.length} tracks, ~${totalMin} min, sequenced to carry you through the run.`,
]
  .filter(Boolean)
  .join(" ");

console.log(`\nCreating/updating Spotify playlist "${playlistName}"...`);
const { playlist, wasUpdate } = await createOrUpdatePlaylist(
  playlistName,
  description,
  ordered.map((s) => s.track.id),
);

console.log(`\n${wasUpdate ? "Updated existing" : "Created new"} playlist: ${playlist.url}`);
