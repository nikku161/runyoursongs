import type { Run } from "../strava/activities.ts";
import { DEFAULT_RUN_TYPES, type RunType } from "./runTypes.ts";

export interface RunTypeStats {
  key: string;
  label: string;
  sampleCount: number;
  avgCadenceSpm: number | null;
  avgPaceSecPerKm: number | null;
  totalDistanceKm: number;
}

export interface RunnerProfile {
  totalRuns: number;
  weeksCovered: number;
  weeklyDistanceKm: number;
  byType: RunTypeStats[];
}

function paceSecPerKm(run: Run): number {
  return run.movingTimeSec / (run.distanceMeters / 1000);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Buckets runs into easy/long/tempo/intervals.
 * Strava's own `workout_type` tag (race/long run/workout) is used when the user set it;
 * everything else ("default run") is bucketed by this athlete's own distance/pace distribution —
 * there is no fixed global threshold, it's relative to how *this* person runs.
 */
function classify(runs: Run[]): Record<string, Run[]> {
  const buckets: Record<string, Run[]> = { easy: [], long: [], tempo: [], intervals: [] };
  const defaults: Run[] = [];

  for (const run of runs) {
    // Below 100m is GPS noise / accidental taps, not a real run — excluded entirely,
    // not just from classification, so it can't skew median pace/distance either.
    if (run.distanceMeters < 100) continue;
    if (run.workoutType === 2) buckets.long.push(run);
    else if (run.workoutType === 1) buckets.tempo.push(run);
    else if (run.workoutType === 3) buckets.intervals.push(run);
    else defaults.push(run);
  }

  if (defaults.length > 0) {
    const medianDistance = median(defaults.map((r) => r.distanceMeters));
    const medianPace = median(defaults.map(paceSecPerKm));

    for (const run of defaults) {
      // Short-and-fast (untagged track reps like "800@1") is intervals, not tempo —
      // checked first so it doesn't get averaged into sustained tempo-effort pace.
      // Pace then decides "tempo" before distance decides "long" — a long run is long
      // at an easy effort; a long run at a fast effort is a tempo run, not a long run.
      if (run.distanceMeters < 1500 && paceSecPerKm(run) <= medianPace * 0.85) {
        buckets.intervals.push(run);
      } else if (paceSecPerKm(run) <= medianPace * 0.93) {
        buckets.tempo.push(run);
      } else if (run.distanceMeters >= medianDistance * 1.4) {
        buckets.long.push(run);
      } else {
        buckets.easy.push(run);
      }
    }
  }

  return buckets;
}

export function buildProfile(runs: Run[], weeks: number): RunnerProfile {
  const buckets = classify(runs);
  const byType: RunTypeStats[] = DEFAULT_RUN_TYPES.map((rt) => {
    const inBucket = buckets[rt.key] ?? [];
    const cadences = inBucket.map((r) => r.cadenceSpm).filter((c): c is number => c !== null);
    const paces = inBucket.map(paceSecPerKm);
    return {
      key: rt.key,
      label: rt.label,
      sampleCount: inBucket.length,
      avgCadenceSpm: cadences.length ? Math.round(cadences.reduce((a, b) => a + b) / cadences.length) : null,
      avgPaceSecPerKm: paces.length ? Math.round(paces.reduce((a, b) => a + b) / paces.length) : null,
      totalDistanceKm: Math.round(inBucket.reduce((s, r) => s + r.distanceMeters, 0) / 100) / 10,
    };
  });

  const totalDistanceKm = runs.reduce((s, r) => s + r.distanceMeters, 0) / 1000;

  return {
    totalRuns: runs.length,
    weeksCovered: weeks,
    weeklyDistanceKm: Math.round((totalDistanceKm / weeks) * 10) / 10,
    byType,
  };
}

/**
 * Overrides default cadence ranges with this athlete's own measured cadence per run type.
 * Needs at least 2 samples with cadence data to trust it; otherwise keeps the generic default.
 */
export function personaliseRunTypes(profile: RunnerProfile): RunType[] {
  return DEFAULT_RUN_TYPES.map((rt) => {
    const stats = profile.byType.find((s) => s.key === rt.key);
    if (!stats || stats.sampleCount < 2 || stats.avgCadenceSpm === null) return rt;
    return {
      ...rt,
      cadenceMin: stats.avgCadenceSpm - 5,
      cadenceMax: stats.avgCadenceSpm + 5,
    };
  });
}

export function formatPace(secPerKm: number): string {
  const min = Math.floor(secPerKm / 60);
  const sec = Math.round(secPerKm % 60);
  return `${min}:${sec.toString().padStart(2, "0")}/km`;
}

/** A single notable run (longest / fastest), enough to render a highlight tile. */
export interface RunHighlight {
  distanceKm: number;
  paceSecPerKm: number | null;
  dateISO: string;
  name: string;
}

/**
 * "Personal highlights" over the profiled window — the metric set the open-source Strava
 * dashboards all converge on (totals, longest run, best pace, biggest week, a consistency
 * streak, and a weekly-volume trend), computed from the runs we already fetch. Kept separate
 * from RunnerProfile (which drives the generator) so it's purely a display concern.
 */
export interface RunnerHighlights {
  totalDistanceKm: number;
  totalMovingTimeSec: number;
  avgRunKm: number;
  longestRun: RunHighlight | null;
  fastestRun: RunHighlight | null;
  biggestWeekKm: number;
  /** Consecutive weeks (Sun–Sun buckets) with at least one run, counted back from the latest run. */
  streakWeeks: number;
  /** Per-week distance, oldest→newest, length `weeks` — a lightweight trend sparkline. */
  weeklyDistancesKm: number[];
}

function toHighlight(run: Run): RunHighlight {
  return {
    distanceKm: Math.round((run.distanceMeters / 1000) * 10) / 10,
    paceSecPerKm: run.distanceMeters > 0 ? Math.round(paceSecPerKm(run)) : null,
    dateISO: run.startDate,
    name: run.name,
  };
}

export function buildHighlights(runs: Run[], weeks: number): RunnerHighlights {
  // Same noise guard as the profiler — sub-100m "runs" are stray GPS taps.
  const real = runs.filter((r) => r.distanceMeters >= 100);

  const empty: RunnerHighlights = {
    totalDistanceKm: 0,
    totalMovingTimeSec: 0,
    avgRunKm: 0,
    longestRun: null,
    fastestRun: null,
    biggestWeekKm: 0,
    streakWeeks: 0,
    weeklyDistancesKm: new Array(weeks).fill(0),
  };
  if (real.length === 0) return empty;

  const totalMeters = real.reduce((s, r) => s + r.distanceMeters, 0);
  const totalDistanceKm = Math.round((totalMeters / 1000) * 10) / 10;

  const longestRun = toHighlight(real.reduce((a, b) => (b.distanceMeters > a.distanceMeters ? b : a)));

  // Fastest is only meaningful over a real distance — a 400m stride would always "win", so
  // prefer runs of at least 1km and only fall back to everything if there are none.
  const forPace = real.filter((r) => r.distanceMeters >= 1000);
  const paceField = (forPace.length ? forPace : real).reduce((a, b) =>
    paceSecPerKm(b) < paceSecPerKm(a) ? b : a,
  );
  const fastestRun = toHighlight(paceField);

  // Bucket by week offset from the start of the window (index 0 = oldest week).
  const startMs = Date.now() - weeks * 7 * 24 * 60 * 60 * 1000;
  const weekly = new Array(weeks).fill(0);
  for (const r of real) {
    const idx = Math.floor((new Date(r.startDate).getTime() - startMs) / (7 * 24 * 60 * 60 * 1000));
    if (idx >= 0 && idx < weeks) weekly[idx] += r.distanceMeters;
  }
  const weeklyDistancesKm = weekly.map((m) => Math.round((m / 1000) * 10) / 10);
  const biggestWeekKm = Math.max(...weeklyDistancesKm);

  // Streak: consecutive non-empty weeks counted backward from the most recent week that has a run.
  let last = weekly.length - 1;
  while (last >= 0 && weekly[last] === 0) last--;
  let streakWeeks = 0;
  for (let i = last; i >= 0 && weekly[i] > 0; i--) streakWeeks++;

  return {
    totalDistanceKm,
    totalMovingTimeSec: real.reduce((s, r) => s + r.movingTimeSec, 0),
    avgRunKm: Math.round((totalMeters / real.length / 1000) * 10) / 10,
    longestRun,
    fastestRun,
    biggestWeekKm,
    streakWeeks,
    weeklyDistancesKm,
  };
}
