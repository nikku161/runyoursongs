/**
 * Our own session — separate from the Spotify/Strava tokens.
 *
 * Connecting a provider proves identity to *them*, not to us. This minimal
 * iron-session (signed, httpOnly cookie) just remembers which internal userId
 * this browser is, plus the short-lived OAuth `state` values used for CSRF
 * protection during the redirect dance. (WEBAPP.md "Our own session" decision.)
 */
import { getIronSession, type SessionOptions } from "iron-session";
import { cookies } from "next/headers";
import { env } from "./env";

export interface SessionData {
  userId?: string;
  spotifyOAuthState?: string;
  stravaOAuthState?: string;
}

function sessionOptions(): SessionOptions {
  return {
    password: env.sessionSecret(),
    cookieName: "prbs_session",
    cookieOptions: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax", // allows the cookie on the top-level OAuth callback redirect
      path: "/",
    },
  };
}

export async function getSession() {
  return getIronSession<SessionData>(await cookies(), sessionOptions());
}
