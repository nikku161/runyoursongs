/**
 * Server-side OAuth token exchange for both providers.
 *
 * Ported from the CLI's src/spotify/auth.ts and src/strava/auth.ts, but as a
 * confidential (server) client: Spotify uses HTTP Basic auth with the client
 * secret instead of PKCE, since the secret lives safely on the server here.
 */
import { env, spotifyRedirectUri } from "./env";
import type { OAuthTokens } from "./tokens";

export async function exchangeSpotifyCode(code: string): Promise<OAuthTokens> {
  const basic = Buffer.from(
    `${env.spotifyClientId()}:${env.spotifyClientSecret()}`,
  ).toString("base64");

  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${basic}`,
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: spotifyRedirectUri(),
    }),
  });

  if (!res.ok) {
    throw new Error(`Spotify token exchange failed (${res.status}): ${await res.text()}`);
  }

  const json = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
    scope?: string;
  };

  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    // 60s safety margin, matching the CLI's convention.
    expiresAt: Date.now() + (json.expires_in - 60) * 1000,
    scope: json.scope,
  };
}

export async function exchangeStravaCode(
  code: string,
): Promise<OAuthTokens & { athleteId?: number }> {
  const res = await fetch("https://www.strava.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.stravaClientId(),
      client_secret: env.stravaClientSecret(),
      code,
      grant_type: "authorization_code",
    }),
  });

  if (!res.ok) {
    throw new Error(`Strava token exchange failed (${res.status}): ${await res.text()}`);
  }

  const json = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_at: number; // epoch seconds
    athlete?: { id: number };
  };

  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresAt: json.expires_at * 1000, // normalise to epoch ms
    athleteId: json.athlete?.id,
  };
}
