import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { createUser, userExists } from "@/lib/db";
import { exchangeStravaCode } from "@/lib/oauth";
import { saveStravaTokens } from "@/lib/tokens";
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

  if (error || !code || !state || state !== session.stravaOAuthState) {
    home.searchParams.set("error", "strava");
    return NextResponse.redirect(home);
  }
  session.stravaOAuthState = undefined;

  try {
    const tokens = await exchangeStravaCode(code);

    let userId = session.userId;
    if (!userId || !(await userExists(userId))) {
      userId = await createUser();
      session.userId = userId;
    }

    await saveStravaTokens(userId, tokens);
    await session.save();

    home.searchParams.set("connected", "strava");
    return NextResponse.redirect(home);
  } catch (e) {
    logError("auth/strava/callback", e);
    home.searchParams.set("error", "strava");
    return NextResponse.redirect(home);
  }
}
