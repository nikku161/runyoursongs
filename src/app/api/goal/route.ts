import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { userExists } from "@/lib/db";
import { getValidStravaToken } from "@/lib/providerTokens";
import { runWithEngineAuth } from "@/engine/authContext";
import { fetchRecentRuns } from "@/strava/activities";
import { buildGoalPlan, recentTraining } from "@/engine/goalPlan";
import { coachNote } from "@/lib/coach";
import { logError } from "@/lib/log";

export const runtime = "nodejs";

const WEEKS = 12;
const ALLOWED_DISTANCES = new Set([5000, 10000, 21097, 42195]);

/**
 * Goal projection + suggested training block. Body: { distanceMeters, goalSec?, weeks? }.
 * Projects the athlete's current time for the distance (Riegel) from their last 12 weeks of runs
 * and builds a safe week-by-week structure. Reuses the engine auth context like /api/profile.
 */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session.userId || !(await userExists(session.userId))) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  let stravaToken: string;
  try {
    stravaToken = await getValidStravaToken(session.userId);
  } catch {
    return NextResponse.json({ error: "strava_not_connected" }, { status: 400 });
  }

  let body: { distanceMeters?: number; goalSec?: number | null; weeks?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }

  const distanceMeters = Number(body.distanceMeters);
  // Accept a preset, or a custom 1–100 km distance.
  if (!ALLOWED_DISTANCES.has(distanceMeters) && !(distanceMeters >= 1000 && distanceMeters <= 100000)) {
    return NextResponse.json({ error: "bad_distance" }, { status: 400 });
  }

  try {
    const plan = await runWithEngineAuth({ stravaToken }, async () => {
      const runs = await fetchRecentRuns(WEEKS);
      const built = buildGoalPlan(runs, {
        distanceMeters,
        goalSec: body.goalSec ?? null,
        weeks: body.weeks,
      });
      // Adaptive coach note (optional, Gemini-gated): only worth asking once there is both a
      // projection and some recent running to react to. Never blocks or breaks the plan.
      const recent = recentTraining(runs);
      if (built.projectedSec !== null && recent.runsLast14d > 0) {
        built.coach = await coachNote({
          distanceLabel: built.distanceLabel,
          projectedSec: built.projectedSec,
          goalSec: built.goalSec,
          goalWasSuggested: built.goalWasSuggested,
          feasibility: built.feasibility,
          currentWeeklyKm: built.currentWeeklyKm,
          weeks: built.weeks.length,
          recent,
        });
      }
      return built;
    });
    return NextResponse.json({ plan });
  } catch (e) {
    logError("api/goal", e);
    return NextResponse.json({ error: "goal_failed" }, { status: 502 });
  }
}
