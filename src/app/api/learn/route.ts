import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { userExists } from "@/lib/db";
import { getValidSpotifyToken, getValidStravaToken } from "@/lib/providerTokens";
import { runWithEngineAuth } from "@/engine/authContext";
import { fetchRecentRuns } from "@/strava/activities";
import { fetchRecentlyPlayed, classifyPlays } from "@/spotify/recentlyPlayed";
import { recordSkip, recordComplete, isRunProcessed, markRunProcessed } from "@/lib/caches";
import { logError } from "@/lib/log";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST — post-run learning. For each recent Strava run not yet processed, compares the
 * run window against Spotify's recently-played history and records skips vs completes,
 * which quietly demote/promote tracks in future generations. Port of the CLI's learn.ts,
 * per-user in Postgres. (Spotify only keeps the last 50 plays, so run this soon after.)
 */
export async function POST() {
  const session = await getSession();
  if (!session.userId || !(await userExists(session.userId))) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }
  const userId = session.userId;

  let spotifyToken: string;
  let stravaToken: string;
  try {
    spotifyToken = await getValidSpotifyToken(userId);
  } catch {
    return NextResponse.json({ error: "spotify_not_connected" }, { status: 400 });
  }
  try {
    stravaToken = await getValidStravaToken(userId);
  } catch {
    return NextResponse.json({ error: "strava_not_connected" }, { status: 400 });
  }

  try {
    const summary = await runWithEngineAuth({ spotifyToken, stravaToken }, async () => {
      const runs = await fetchRecentRuns(2); // older plays are gone from history anyway
      const plays = await fetchRecentlyPlayed();
      if (plays.length === 0) {
        return { processedRuns: 0, skips: 0, completes: 0, reason: "no_play_history" as const };
      }

      const historyStart = plays[0].playedAt;
      let processedRuns = 0;
      let skips = 0;
      let completes = 0;

      for (const run of runs) {
        if (await isRunProcessed(userId, run.id)) continue;
        const runStart = new Date(run.startDate).getTime();
        const runEnd = runStart + run.movingTimeSec * 1000;
        if (runEnd < historyStart) continue; // finished before our visible history

        const outcomes = classifyPlays(plays, runStart, runEnd);
        if (outcomes.length === 0) continue;

        for (const o of outcomes) {
          if (o.skipped) {
            await recordSkip(userId, o.trackId, run.id);
            skips++;
          } else {
            await recordComplete(userId, o.trackId, run.id);
            completes++;
          }
        }
        await markRunProcessed(userId, run.id);
        processedRuns++;
      }

      return { processedRuns, skips, completes };
    });

    return NextResponse.json(summary);
  } catch (e) {
    logError("api/learn", e, { userId });
    return NextResponse.json({ error: "learn_failed" }, { status: 502 });
  }
}
