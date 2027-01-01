import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { createUser, userExists } from "@/lib/db";
import { exchangeSpotifyCode } from "@/lib/oauth";
import { saveSpotifyTokens } from "@/lib/tokens";
import { appUrl } from "@/lib/env";
import { logError } from "@/lib/log";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const session = await getSession();
  const params = req.nextUrl.searchParams;
  const home = new URL(appUrl()); // includes the basePath; "/" would strip it to the domain root

  const error = params.get("error");
  const code = params.get("code");
  const state = params.get("state");

  // CSRF: the state must match what we stashed in the session before redirecting.
  if (error || !code || !state || state !== session.spotifyOAuthState) {
    home.searchParams.set("error", "spotify");
    return NextResponse.redirect(home);
  }
  session.spotifyOAuthState = undefined;

  try {
    const tokens = await exchangeSpotifyCode(code);

    // Reuse this browser's user if it already has one, otherwise mint a new one.
    let userId = session.userId;
    if (!userId || !(await userExists(userId))) {
      userId = await createUser();
      session.userId = userId;
    }

    await saveSpotifyTokens(userId, tokens);
    await session.save();

    home.searchParams.set("connected", "spotify");
    return NextResponse.redirect(home);
  } catch (e) {
    logError("auth/spotify/callback", e);
    home.searchParams.set("error", "spotify");
    return NextResponse.redirect(home);
  }
}
