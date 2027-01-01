import { NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { userExists } from "@/lib/db";
import { getValidSpotifyToken, getValidStravaToken } from "@/lib/providerTokens";
import { runWithEngineAuth } from "@/engine/authContext";
import { fetchRecentRuns } from "@/strava/activities";
import { fetchAthlete } from "@/strava/athlete";
import { fetchSpotifyProfile } from "@/spotify/profile";
import { buildRunnerCard } from "@/engine/card";
import { logError } from "@/lib/log";
import { CARD_CACHE_HEADERS, readCardCache, writeCardCache } from "@/lib/cardCache";

export const runtime = "nodejs";

const WEEKS = 12;

/**
 * The runner card: the athlete's name/photo (Strava `/athlete`) plus the derived game-style
 * card (OVR, archetype, attribute bars) from their last 12 weeks of runs. Reuses the CLI
 * engine via the AsyncLocalStorage auth context, same as /api/profile.
 */
export async function GET() {
  const session = await getSession();
  if (!session.userId || !(await userExists(session.userId))) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }
  const userId = session.userId;

  const cached = readCardCache(userId);
  if (cached) return NextResponse.json(cached, { headers: CARD_CACHE_HEADERS });

  let stravaToken: string;
  try {
    stravaToken = await getValidStravaToken(userId);
  } catch {
    return NextResponse.json({ error: "strava_not_connected" }, { status: 400 });
  }

  // The card portrait is the user's Spotify profile photo (preferred) — best-effort, so a missing
  // Spotify connection or photo simply falls back to the Strava photo and never fails the card.
  async function spotifyPhoto(): Promise<string | null> {
    try {
      const spotifyToken = await getValidSpotifyToken(userId);
      const profile = await runWithEngineAuth({ spotifyToken }, () => fetchSpotifyProfile());
      return profile.photoUrl;
    } catch {
      return null;
    }
  }

  try {
    const [data, spPhoto] = await Promise.all([
      runWithEngineAuth({ stravaToken }, async () => {
        const [runs, athlete] = await Promise.all([fetchRecentRuns(WEEKS), fetchAthlete()]);
        return { athlete, card: buildRunnerCard(runs, WEEKS), weeks: WEEKS };
      }),
      spotifyPhoto(),
    ]);
    const athlete = { ...data.athlete, photoUrl: spPhoto ?? data.athlete.photoUrl };
    const body = { ...data, athlete };
    writeCardCache(userId, body);
    return NextResponse.json(body, { headers: CARD_CACHE_HEADERS });
  } catch (e) {
    logError("api/card", e);
    return NextResponse.json({ error: "card_failed" }, { status: 502 });
  }
}
