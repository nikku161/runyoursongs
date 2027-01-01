import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { userExists } from "@/lib/db";
import { getValidStravaToken } from "@/lib/providerTokens";
import { runWithEngineAuth } from "@/engine/authContext";
import { fetchRunsPage } from "@/strava/activities";
import { logError } from "@/lib/log";

export const runtime = "nodejs";

/** A lightweight run row for the story picker — enough to label the choice, not the full share. */
interface RunRow {
  id: number;
  name: string;
  dateISO: string;
  distanceKm: number;
}

/**
 * One page of the athlete's runs (most-recent first) so they can pick ANY run to turn into a
 * story, not just the latest. `?page=` is 1-based. Photos aren't on this payload, so the picker
 * doesn't flag them; the image route resolves the photo for whichever run is chosen.
 */
export async function GET(req: Request) {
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

  const page = Math.max(1, Number(new URL(req.url).searchParams.get("page") ?? "1") || 1);

  try {
    const { runs, hasMore } = await runWithEngineAuth({ stravaToken }, () => fetchRunsPage(page, 30));
    const rows: RunRow[] = runs.map((r) => ({
      id: r.id,
      name: r.name,
      dateISO: r.startDate,
      distanceKm: Math.round((r.distanceMeters / 1000) * 100) / 100,
    }));
    return NextResponse.json({ runs: rows, hasMore, page });
  } catch (e) {
    logError("api/share/runs", e);
    return NextResponse.json({ error: "runs_failed" }, { status: 502 });
  }
}
