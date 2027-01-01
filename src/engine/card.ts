import type { Run } from "../strava/activities.ts";
import { buildHighlights } from "./profile.ts";
import {
  gradeAdjustedPaceSecPerKm,
  thresholdPaceSecPerKm,
  trainingLoad,
  aerobicEfficiency,
} from "./metrics.ts";

/**
 * The game-style "runner card" — an OVR rating, an archetype, and five 0–99 attribute
 * bars, all derived from the athlete's Strava runs (NO VO2max: it isn't exposed by the API,
 * so "Engine" is an honest VDOT-style estimate from best effort). Pure and deterministic so
 * it's easy to reason about and unit-test; the API route layers name/photo on top.
 *
 * v1 uses fixed recreational-runner floors/ceilings per attribute (documented inline). v2 can
 * swap these for real percentiles across our own users to make it a true leaderboard.
 */

export type Tier = "Bronze" | "Silver" | "Gold" | "Elite";

export interface CardAttribute {
  key: "endurance" | "speed" | "consistency" | "climb" | "engine" | "load";
  label: string;
  score: number; // 1–99
  /** True for estimates (Engine, Grit): signals the UI to append an "est." marker. */
  est?: boolean;
}

export interface RunnerCard {
  overall: number; // 1–99
  tier: Tier;
  archetype: string;
  attributes: CardAttribute[];
  micro: {
    totalDistanceKm: number;
    longestKm: number;
    streakWeeks: number;
    bestPaceSecPerKm: number | null;
    /** Average weekly training load (TSS-style) over the window. */
    weeklyTss: number;
    /** Aerobic efficiency factor, null when too few HR-equipped runs to trust it. */
    aerobicEf: number | null;
    /** Percent change in aerobic efficiency across the window (direction of the EF number). */
    aerobicEfTrendPct: number | null;
  };
  /** Per-week distance, oldest→newest — the card's mini trend sparkline. */
  spark: number[];
}

/** Map a value in [lo, hi] to a 1–99 rating (higher value ⇒ higher rating), clamped. */
function norm(value: number, lo: number, hi: number): number {
  if (hi === lo) return 1;
  const t = (value - lo) / (hi - lo);
  return Math.max(1, Math.min(99, Math.round(1 + t * 98)));
}

/** Same, but lower is better (pace): `slow` maps to 1, `fast` maps to 99. */
function normInverse(value: number, slow: number, fast: number): number {
  return norm(slow - value, 0, slow - fast);
}

const ARCHETYPE: Record<CardAttribute["key"], string> = {
  endurance: "Endurance",
  speed: "Speedster",
  consistency: "Grinder",
  climb: "Climber",
  engine: "Engine",
  load: "Workhorse",
};

function tierFor(ovr: number): Tier {
  if (ovr >= 85) return "Elite";
  if (ovr >= 72) return "Gold";
  if (ovr >= 58) return "Silver";
  return "Bronze";
}

export function buildRunnerCard(runs: Run[], weeks: number): RunnerCard {
  const h = buildHighlights(runs, weeks);
  const real = runs.filter((r) => r.distanceMeters >= 100);

  const runsPerWeek = real.length / weeks;
  const weeklyKm = h.totalDistanceKm / weeks;

  // Endurance — how far: weekly volume (weighted more) + longest single run.
  const endurance = Math.round(
    0.6 * norm(weeklyKm, 5, 60) + 0.4 * norm(h.longestRun?.distanceKm ?? 0, 3, 30),
  );

  // Speed — best sustained pace, grade-adjusted so a hilly best effort is not penalised.
  const forPace = real.filter((r) => r.distanceMeters >= 1000);
  const paceSet = forPace.length ? forPace : real;
  const bestGap = paceSet.length ? Math.min(...paceSet.map(gradeAdjustedPaceSecPerKm)) : null;
  const speed = bestGap ? normInverse(bestGap, 420, 210) : 1;

  // Consistency — shows up: streak length + run frequency.
  const consistency = Math.round(
    0.5 * norm(h.streakWeeks, 0, weeks) + 0.5 * norm(runsPerWeek, 0.5, 5),
  );

  // Climb — average elevation gain per km across all runs (Strava gives this even on flat runs).
  const totalElev = real.reduce((s, r) => s + r.elevationMeters, 0);
  const elevPerKm = h.totalDistanceKm > 0 ? totalElev / h.totalDistanceKm : 0;
  const climb = norm(elevPerKm, 2, 25);

  // Engine (est.) — VDOT-style: Riegel-normalise every ≥1km run to an equivalent 5k time and
  // take the best, so holding a pace over distance rewards more than a short sprint. Uses
  // grade-adjusted time, consistent with Speed. Not VO2max.
  let engine = speed; // sensible fallback if nothing ≥1km
  if (forPace.length) {
    const best5kSec = Math.min(
      ...forPace.map((r) => {
        const gapTime = gradeAdjustedPaceSecPerKm(r) * (r.distanceMeters / 1000);
        return gapTime * Math.pow(5000 / r.distanceMeters, 1.06);
      }),
    );
    engine = normInverse(best5kSec / 5, 420, 200);
  }

  // Grit (est.) — training load: volume x intensity over the window (TSS-style), HR-driven when
  // present, pace-driven otherwise. Rewards doing the work, not just showing up (that's Consistency).
  const threshold = thresholdPaceSecPerKm(real);
  const load = trainingLoad(real, weeks, threshold);
  const loadScore = norm(load.weeklyTss, 150, 650);

  const ef = aerobicEfficiency(real);

  const attributes: CardAttribute[] = [
    { key: "endurance", label: "Endurance", score: endurance },
    { key: "speed", label: "Speed", score: speed },
    { key: "consistency", label: "Consistency", score: consistency },
    { key: "climb", label: "Climb", score: climb },
    { key: "engine", label: "Engine", score: engine, est: true },
    { key: "load", label: "Grit", score: loadScore, est: true },
  ];

  const overall = Math.max(
    1,
    Math.min(
      99,
      Math.round(
        0.22 * endurance + 0.18 * speed + 0.18 * consistency + 0.06 * climb + 0.2 * engine + 0.16 * loadScore,
      ),
    ),
  );

  // Archetype = standout attribute, unless the spread is tight → All-Rounder.
  const top = [...attributes].sort((a, b) => b.score - a.score)[0];
  const spread = top.score - Math.min(...attributes.map((a) => a.score));
  const archetype = spread <= 10 ? "All-Rounder" : ARCHETYPE[top.key];

  return {
    overall,
    tier: tierFor(overall),
    archetype,
    attributes,
    micro: {
      totalDistanceKm: h.totalDistanceKm,
      longestKm: h.longestRun?.distanceKm ?? 0,
      streakWeeks: h.streakWeeks,
      bestPaceSecPerKm: h.fastestRun?.paceSecPerKm ?? null,
      weeklyTss: load.weeklyTss,
      aerobicEf: ef?.ef ?? null,
      aerobicEfTrendPct: ef?.trendPct ?? null,
    },
    spark: h.weeklyDistancesKm,
  };
}
