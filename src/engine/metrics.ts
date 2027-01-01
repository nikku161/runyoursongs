import type { Run } from "../strava/activities.ts";

/**
 * Derived running metrics computed from the summary Strava activities we already fetch
 * (distance, time, elevation gain, average/max HR). No per-activity stream calls, so these
 * are cheap and rate-limit-safe, at the cost of being honest estimates rather than
 * stream-accurate numbers. Every approximation and its source assumption is documented inline.
 *
 * Pure and deterministic: safe to import on both server and client (no I/O, no SQLite).
 */

const RIEGEL = 1.06;

export function paceSecPerKm(run: Run): number {
  return run.distanceMeters > 0 ? run.movingTimeSec / (run.distanceMeters / 1000) : 0;
}

/**
 * Grade-adjusted pace.
 *
 * True GAP needs the per-point grade stream; from the summary payload we only have total
 * ascent. So we convert ascent into "flat-equivalent" distance: climbing 1 m vertical costs
 * roughly the energy of running ~8 m on the flat (a mid-range value from the standard running
 * energy-cost-of-grade curves, e.g. Minetti). The run's effective flat distance is therefore
 * distance + 8 x ascent, and GAP is time over that. It only accounts for ascent (descent has a
 * smaller, noisier cost and is not in the summary), so it is deliberately conservative.
 */
export const ELEV_FLAT_FACTOR = 8;

export function gradeAdjustedPaceSecPerKm(run: Run): number {
  if (run.distanceMeters <= 0) return 0;
  const flatEquivMeters = run.distanceMeters + ELEV_FLAT_FACTOR * Math.max(0, run.elevationMeters);
  return run.movingTimeSec / (flatEquivMeters / 1000);
}

function riegel(t1: number, d1: number, d2: number): number {
  return t1 * Math.pow(d2 / d1, RIEGEL);
}

/**
 * This athlete's estimated threshold pace (sec/km): the pace they could roughly hold for an hour.
 * We take their best recent effort (Riegel-normalised to a 5k time, grade-adjusted so a hilly PB
 * still counts), then add ~12 s/km, since threshold pace sits a little easier than 5k race pace.
 * Returns null if there is no run of at least 1 km to anchor it.
 */
export function thresholdPaceSecPerKm(runs: Run[]): number | null {
  const cand = runs.filter((r) => r.distanceMeters >= 1000 && r.movingTimeSec > 0);
  if (!cand.length) return null;
  const best5kSec = Math.min(
    ...cand.map((r) => {
      // Use grade-adjusted time so a hilly best effort is not unfairly slower than a flat one.
      const gapTime = gradeAdjustedPaceSecPerKm(r) * (r.distanceMeters / 1000);
      return riegel(gapTime, r.distanceMeters, 5000);
    }),
  );
  return best5kSec / 5 + 12;
}

export interface TrainingLoad {
  /** Average weekly training-stress score over the window. */
  weeklyTss: number;
  /** True when heart rate drove the intensity factor for most runs (more accurate than pace-only). */
  usedHr: boolean;
}

/**
 * Weekly training load, TSS-style (volume x intensity^2).
 *
 * Per run: TSS = hours x IF^2 x 100, where IF (intensity factor) is effort relative to threshold.
 *  - With HR: IF = avgHR / LTHR, where LTHR (lactate-threshold HR) is estimated as 90% of the
 *    highest max-HR we have seen from this athlete (a standard rough proxy for HRmax -> LTHR).
 *  - Without HR: IF = thresholdPace / gradeAdjustedPace, so a faster run scores a higher IF and
 *    hills are credited. Needs a threshold-pace anchor; if there is none, that run contributes 0.
 * IF is clamped to [0.5, 1.15] so a single freak data point cannot dominate the score.
 */
export function trainingLoad(runs: Run[], weeks: number, thresholdPace: number | null): TrainingLoad {
  const real = runs.filter((r) => r.distanceMeters >= 100 && r.movingTimeSec > 0);
  if (!real.length || weeks <= 0) return { weeklyTss: 0, usedHr: false };

  const hrMax = Math.max(0, ...real.map((r) => r.maxHeartrate ?? 0));
  const lthr = hrMax > 0 ? hrMax * 0.9 : 0;

  let total = 0;
  let hrRuns = 0;
  for (const r of real) {
    const hours = r.movingTimeSec / 3600;
    let intensity: number | null = null;
    if (r.avgHeartrate && lthr > 0) {
      intensity = r.avgHeartrate / lthr;
      hrRuns++;
    } else if (thresholdPace) {
      intensity = thresholdPace / gradeAdjustedPaceSecPerKm(r);
    }
    if (intensity === null) continue;
    const ifClamped = Math.max(0.5, Math.min(1.15, intensity));
    total += hours * ifClamped * ifClamped * 100;
  }

  return { weeklyTss: Math.round(total / weeks), usedHr: hrRuns >= real.length / 2 && hrRuns > 0 };
}

export interface AerobicEfficiency {
  /** Efficiency factor: metres covered per minute, per heart beat. Higher = more aerobically fit. */
  ef: number;
  /** Percent change in EF from the earlier half of the window to the recent half. */
  trendPct: number;
  sampleCount: number;
}

/**
 * Aerobic efficiency (EF = speed in m/min / average HR), the standard way to track aerobic fitness
 * while controlling for how hard a run felt: at the same HR, a fitter runner simply moves faster.
 * We also split the window in half chronologically and report the percent change, so the number
 * carries a direction, not just a level. Needs at least 4 HR-equipped runs of >=1 km; else null.
 */
export function aerobicEfficiency(runs: Run[]): AerobicEfficiency | null {
  const withHr = runs
    .filter((r) => r.avgHeartrate && r.avgHeartrate > 0 && r.distanceMeters >= 1000 && r.movingTimeSec > 0)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (withHr.length < 4) return null;

  const efOf = (r: Run) => (r.distanceMeters / r.movingTimeSec) * 60 / (r.avgHeartrate as number);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

  const ef = mean(withHr.map(efOf));
  const mid = Math.floor(withHr.length / 2);
  const earlier = mean(withHr.slice(0, mid).map(efOf));
  const recent = mean(withHr.slice(mid).map(efOf));
  const trendPct = earlier > 0 ? ((recent - earlier) / earlier) * 100 : 0;

  return {
    ef: Math.round(ef * 100) / 100,
    trendPct: Math.round(trendPct),
    sampleCount: withHr.length,
  };
}

// ─────────────────────────────── Structured workouts ───────────────────────────────

export type WorkoutRunType = "easy" | "long" | "tempo" | "intervals";

export interface WorkoutStep {
  label: string;
  /** Target pace as "m:ss/km", or null for an effort-based cue (easy/recovery). */
  targetPace: string | null;
  /** Effort words shown when there is no hard pace target. */
  effort: string;
}

export interface StructuredWorkout {
  runType: WorkoutRunType;
  title: string;
  steps: WorkoutStep[];
  /** One-line honest caveat about where the paces come from. */
  note: string;
}

function fmtPace(secPerKm: number): string {
  const min = Math.floor(secPerKm / 60);
  const sec = Math.round(secPerKm % 60);
  return `${min}:${sec.toString().padStart(2, "0")}/km`;
}

/**
 * Turn a run type + the athlete's threshold pace into an actual session prescription (warm-up,
 * main set, cool-down) with target paces, so the cadence-matched playlist is paired with a real
 * workout instead of just a duration. Paces are derived from threshold pace using the usual
 * offsets (intervals a touch faster than 5k, tempo at threshold, easy/long by feel). Deterministic.
 *
 * thresholdPace may be null (no Strava anchor yet): the structure and effort cues still render,
 * just without hard pace numbers.
 */
export function buildWorkout(
  runType: WorkoutRunType,
  thresholdPace: number | null,
  minutes: number,
): StructuredWorkout {
  // Offsets from threshold pace (sec/km). Negative = faster than threshold.
  const intervalPace = thresholdPace !== null ? fmtPace(thresholdPace - 20) : null;
  const tempoPace = thresholdPace !== null ? fmtPace(thresholdPace) : null;

  if (runType === "intervals") {
    const reps = minutes >= 30 ? 8 : 6;
    return {
      runType,
      title: `${reps} x 400 m session`,
      steps: [
        { label: "Warm-up 10 min", targetPace: null, effort: "easy, relaxed" },
        {
          label: `${reps} x 400 m hard`,
          targetPace: intervalPace,
          effort: intervalPace ? "around 5K effort" : "hard but repeatable",
        },
        { label: "200 m jog between reps", targetPace: null, effort: "recovery" },
        { label: "Cool-down 10 min", targetPace: null, effort: "easy" },
      ],
      note: thresholdPace
        ? "Target paces are estimated from your recent best effort on Strava."
        : "Log a run of 1 km or more on Strava and we can add target paces.",
    };
  }

  if (runType === "tempo") {
    const blockMin = Math.max(15, Math.min(30, minutes - 20));
    return {
      runType,
      title: `${blockMin} min tempo`,
      steps: [
        { label: "Warm-up 10 min", targetPace: null, effort: "easy, relaxed" },
        {
          label: `${blockMin} min continuous`,
          targetPace: tempoPace,
          effort: tempoPace ? "comfortably hard" : "comfortably hard, controlled",
        },
        { label: "Cool-down 10 min", targetPace: null, effort: "easy" },
      ],
      note: thresholdPace
        ? "Tempo pace is your estimated threshold pace from Strava."
        : "Log a run of 1 km or more on Strava and we can add a target pace.",
    };
  }

  if (runType === "long") {
    return {
      runType,
      title: `${minutes} min long run`,
      steps: [
        { label: `${minutes} min steady`, targetPace: null, effort: "easy, conversational throughout" },
        { label: "Optional last 10 min", targetPace: tempoPace, effort: "lift to steady if feeling good" },
      ],
      note: "Long runs are best run by feel, at a pace you could hold a conversation at.",
    };
  }

  return {
    runType: "easy",
    title: `${minutes} min easy run`,
    steps: [{ label: `${minutes} min`, targetPace: null, effort: "easy, conversational" }],
    note: "Easy runs build your aerobic base. Keep it genuinely easy.",
  };
}
