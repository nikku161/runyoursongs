import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { userExists } from "@/lib/db";
import { getValidStravaToken } from "@/lib/providerTokens";
import { runWithEngineAuth } from "@/engine/authContext";
import { fetchActivity, fetchLatestRun } from "@/strava/activities";
import { toRunShare } from "@/lib/runShare";
import { latestUnsharedRun } from "@/lib/runEvents";
import { logError } from "@/lib/log";

export const runtime = "nodejs";

/**
 * The run to offer for sharing: a specific activity (?id) or the athlete's most recent run.
 * `isNew` is true when the webhook has flagged this run as freshly-saved and not yet shared,
 * so the UI can nudge "you just ran — make your story".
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

  const idParam = new URL(req.url).searchParams.get("id");
  const id = idParam ? Number(idParam) : null;

  try {
    const run = await runWithEngineAuth({ stravaToken }, () =>
      id ? fetchActivity(id) : fetchLatestRun(),
    );
    if (!run) return NextResponse.json({ run: null });
    const unshared = await latestUnsharedRun(session.userId);
    return NextResponse.json({ run: toRunShare(run), isNew: unshared === run.id });
  } catch (e) {
    logError("api/share/run", e);
    return NextResponse.json({ error: "share_failed" }, { status: 502 });
  }
}
