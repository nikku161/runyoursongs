/** Fetches recent runs from Strava and prints a personalised cadence/pace profile per run type. */
import { fetchRecentRuns } from "../strava/activities.ts";
import { buildProfile, personaliseRunTypes, formatPace } from "../engine/profile.ts";

const WEEKS = 12;

console.log(`Fetching runs from the last ${WEEKS} weeks...`);
const runs = await fetchRecentRuns(WEEKS);
console.log(`Found ${runs.length} runs.\n`);

if (runs.length === 0) {
  console.log("No runs found — nothing to profile yet.");
  process.exit(0);
}

const profile = buildProfile(runs, WEEKS);

console.log("================ RUNNER PROFILE ================");
console.log(`Total runs (last ${profile.weeksCovered}wk): ${profile.totalRuns}`);
console.log(`Average weekly distance:      ${profile.weeklyDistanceKm} km\n`);

for (const stats of profile.byType) {
  if (stats.sampleCount === 0) {
    console.log(`${stats.label.padEnd(12)}: no runs classified into this bucket yet`);
    continue;
  }
  const cadence = stats.avgCadenceSpm !== null ? `${stats.avgCadenceSpm} spm` : "no cadence data";
  const pace = stats.avgPaceSecPerKm !== null ? formatPace(stats.avgPaceSecPerKm) : "n/a";
  console.log(
    `${stats.label.padEnd(12)}: ${String(stats.sampleCount).padStart(2)} runs, ${stats.totalDistanceKm.toFixed(1)} km total, ${pace} avg pace, ${cadence} avg cadence`,
  );
}

console.log("\n---- Personalised BPM target ranges (for the playlist matcher) ----");
for (const rt of personaliseRunTypes(profile)) {
  console.log(`${rt.label.padEnd(12)}: ${rt.cadenceMin}-${rt.cadenceMax} spm`);
}

const noCadence = profile.byType.every((s) => s.avgCadenceSpm === null);
if (noCadence) {
  console.log(
    "\nNote: no cadence data found on any run. Your recording device may not track cadence — " +
      "falling back to generic defaults from src/engine/runTypes.ts.",
  );
}
