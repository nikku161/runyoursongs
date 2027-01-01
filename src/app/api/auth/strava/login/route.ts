import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { getSession } from "@/lib/session";
import { env, STRAVA_SCOPES, stravaRedirectUri } from "@/lib/env";

export const runtime = "nodejs";

export async function GET() {
  const session = await getSession();
  const state = randomBytes(16).toString("hex");
  session.stravaOAuthState = state;
  await session.save();

  const authUrl = new URL("https://www.strava.com/oauth/authorize");
  authUrl.search = new URLSearchParams({
    client_id: env.stravaClientId(),
    redirect_uri: stravaRedirectUri(),
    response_type: "code",
    approval_prompt: "auto",
    scope: STRAVA_SCOPES,
    state,
  }).toString();

  return NextResponse.redirect(authUrl);
}
