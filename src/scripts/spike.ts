/**
 * Phase 0 spike: export the whole Spotify library, resolve BPM for every track,
 * and report coverage + how many songs fit each run type.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { exportLibrary, whoAmI } from "../spotify/library.ts";
import { resolveBpm } from "../bpm/resolver.ts";
import { resolveGenres } from "../tags/resolveGenres.ts";
import { resolveMoodTags } from "../tags/resolveMoodTags.ts";
import { lastfmEnabled } from "../tags/lastfm.ts";
import { DEFAULT_RUN_TYPES, bpmMatchesCadence } from "../engine/runTypes.ts";
import type { LibraryTrack } from "../engine/libraryTrack.ts";

console.log(`Connected as: ${await whoAmI()}\n`);

const tracks = await exportLibrary();
console.log(`\nUnique tracks in library: ${tracks.length}\n`);

const { resolved, stats } = await resolveBpm(tracks);

const covered = stats.total - stats.unresolved;
const pct = stats.total === 0 ? 0 : Math.round((covered / stats.total) * 1000) / 10;

console.log("\n================ BPM COVERAGE REPORT ================");
console.log(`Total unique tracks:   ${stats.total}`);
console.log(`Resolved (cache):      ${stats.fromCache}`);
console.log(`Resolved (ReccoBeats): ${stats.fromRecco}`);
console.log(`Resolved (GetSongBPM): ${stats.fromGetSongBpm}`);
console.log(`Unresolved:            ${stats.unresolved}`);
console.log(`Coverage:              ${pct}%`);

console.log("\n---- Songs fitting each run type (incl. half/double time) ----");
const withBpm = resolved.filter((t): t is typeof t & { bpm: number } => t.bpm !== null);
for (const rt of DEFAULT_RUN_TYPES) {
  const fits = withBpm.filter((t) => bpmMatchesCadence(t.bpm, rt.cadenceMin, rt.cadenceMax));
  const minutes = Math.round(fits.reduce((s, t) => s + t.durationMs, 0) / 60000);
  console.log(
    `${rt.label.padEnd(12)} (${rt.cadenceMin}-${rt.cadenceMax} spm): ${String(fits.length).padStart(4)} songs (~${minutes} min of music)`,
  );
}

// Only bother looking up genre for tracks we could actually use (BPM known) —
// no point spending iTunes lookups on tracks that will never be selected.
const usableTracks = resolved.filter((t) => t.bpm !== null).map((t) => ({ id: t.id, name: t.name, artist: t.artist }));

const genreMap = await resolveGenres(usableTracks);

let tagsMap = new Map<string, string[]>();
if (lastfmEnabled()) {
  tagsMap = await resolveMoodTags(usableTracks);
} else {
  console.log("\n(No LASTFM_API_KEY set — skipping mood/occasion tags. See ACTIONS.md Phase B.5.)");
}

const withGenre: LibraryTrack[] = resolved.map((t) => ({
  ...t,
  genre: genreMap.get(t.id) ?? null,
  moodTags: tagsMap.get(t.id) ?? [],
}));

const genreCounts = new Map<string, number>();
for (const t of withGenre) if (t.genre) genreCounts.set(t.genre, (genreCounts.get(t.genre) ?? 0) + 1);
const topGenreLines = [...genreCounts.entries()]
  .sort((a, b) => b[1] - a[1])
  .slice(0, 8)
  .map(([g, c]) => `  ${g.padEnd(20)} ${c}`);
console.log("\n---- Genre breakdown (top 8, via iTunes) ----");
console.log(topGenreLines.join("\n"));

if (lastfmEnabled()) {
  const tagCounts = new Map<string, number>();
  for (const t of withGenre) for (const tag of t.moodTags) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
  const topTagLines = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([tag, c]) => `  ${tag.padEnd(20)} ${c}`);
  console.log("\n---- Top mood/occasion tags (via Last.fm) ----");
  console.log(topTagLines.join("\n"));
}

const outFile = path.resolve(import.meta.dirname, "..", "..", "library-with-bpm.json");
writeFileSync(outFile, JSON.stringify(withGenre, null, 2));
console.log(`\nFull library with BPM + genre + tags written to ${path.basename(outFile)}`);

if (stats.unresolved > 0) {
  console.log("\nSample unresolved tracks:");
  for (const t of resolved.filter((t) => t.bpm === null).slice(0, 10)) {
    console.log(`  - ${t.name} — ${t.artist}`);
  }
}
