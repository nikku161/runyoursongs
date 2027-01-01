import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { userExists } from "@/lib/db";
import { getValidStravaToken } from "@/lib/providerTokens";
import { runWithEngineAuth } from "@/engine/authContext";
import { fetchRecentRuns } from "@/strava/activities";
import { buildProfile, buildHighlights, personaliseRunTypes } from "@/engine/profile";
import { thresholdPaceSecPerKm } from "@/engine/metrics";
import { logError } from "@/lib/log";

export const runtime = "nodejs";

const WEEKS = 12;

/**
 * The runner's profile: cadence per run type from their last 12 weeks of Strava runs,
 * with the personalised target ranges the generator will use. Reuses the CLI engine
 * (fetchRecentRuns + buildProfile + personaliseRunTypes) via the AsyncLocalStorage auth
 * context. (Top genres + favourites count arrive with the P2 genre orchestration.)
 */
export async function GET() {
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

  try {
    const data = await runWithEngineAuth({ stravaToken }, async () => {
      const runs = await fetchRecentRuns(WEEKS);
      const profile = buildProfile(runs, WEEKS);
      const highlights = buildHighlights(runs, WEEKS);
      const runTypes = personaliseRunTypes(profile);
      return {
        profile,
        highlights,
        // Anchors the structured-workout target paces in the run builder. Null when there is no
        // run of at least 1 km yet to estimate from.
        thresholdPaceSecPerKm: thresholdPaceSecPerKm(runs),
        cadenceTargets: runTypes.map((rt) => ({
          key: rt.key,
          label: rt.label,
          cadenceMin: rt.cadenceMin,
          cadenceMax: rt.cadenceMax,
        })),
      };
    });
    return NextResponse.json(data);
  } catch (e) {
    logError("api/profile", e);
    return NextResponse.json({ error: "profile_failed" }, { status: 502 });
  }
}
