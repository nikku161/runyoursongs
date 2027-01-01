import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { getSession } from "@/lib/session";
import { env, SPOTIFY_SCOPES, spotifyRedirectUri } from "@/lib/env";

export const runtime = "nodejs";

export async function GET() {
  const session = await getSession();
  const state = randomBytes(16).toString("hex");
  session.spotifyOAuthState = state;
  await session.save();

  const authUrl = new URL("https://accounts.spotify.com/authorize");
  authUrl.search = new URLSearchParams({
    client_id: env.spotifyClientId(),
    response_type: "code",
    redirect_uri: spotifyRedirectUri(),
    scope: SPOTIFY_SCOPES,
    state,
  }).toString();

  return NextResponse.redirect(authUrl);
}
