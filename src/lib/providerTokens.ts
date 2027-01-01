/**
 * Per-user token accessors with refresh — the CLI's getAccessToken() logic
 * (src/spotify/auth.ts, src/strava/auth.ts) ported to read/write encrypted tokens in
 * Postgres instead of JSON files. Every P2 route (generate/profile/learn) calls these
 * to get a live access token for the logged-in user.
 */
import { getSql } from "./db";
import { decrypt } from "./crypto";
import { saveSpotifyTokens, saveStravaTokens } from "./tokens";
import { env } from "./env";

interface StoredRow {
  access_token_enc: string;
  refresh_token_enc: string;
  expires_at: string | number; // bigint comes back as string from the driver
}

async function readTokens(
  table: "spotify_tokens" | "strava_tokens",
  userId: string,
): Promise<{ access: string; refresh: string; expiresAt: number } | null> {
  const sql = getSql();
  // Table name can't be parameterised; it's an internal literal, never user input.
  const rows =
    table === "spotify_tokens"
      ? ((await sql`SELECT access_token_enc, refresh_token_enc, expires_at FROM spotify_tokens WHERE user_id = ${userId}`) as StoredRow[])
      : ((await sql`SELECT access_token_enc, refresh_token_enc, expires_at FROM strava_tokens WHERE user_id = ${userId}`) as StoredRow[]);
  const r = rows[0];
  if (!r) return null;
  return {
    access: decrypt(r.access_token_enc),
    refresh: decrypt(r.refresh_token_enc),
    expiresAt: Number(r.expires_at),
  };
}

/** A valid Spotify access token for this user, refreshing + persisting if expired. */
export async function getValidSpotifyToken(userId: string): Promise<string> {
  const t = await readTokens("spotify_tokens", userId);
  if (!t) throw new Error("Spotify not connected for this user.");
  if (Date.now() < t.expiresAt) return t.access;

  // The bring-your-own-Spotify-app option went away with the one-path pivot, so no byo_spotify row
  // can be created any more and this always fell through to the shared app credentials. Dropping
  // the lookup also removes a DB round trip from every token refresh.
  const clientId = env.spotifyClientId();
  const clientSecret = env.spotifyClientSecret();
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${basic}`,
    },
    body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: t.refresh }),
  });
  if (!res.ok) {
    throw new Error(`Spotify token refresh failed (${res.status}): ${await res.text()}`);
  }
  const j = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    scope?: string;
  };
  // Spotify may omit refresh_token on refresh; keep the existing one.
  const tokens = {
    accessToken: j.access_token,
    refreshToken: j.refresh_token ?? t.refresh,
    expiresAt: Date.now() + (j.expires_in - 60) * 1000,
    scope: j.scope,
  };
  await saveSpotifyTokens(userId, tokens);
  return tokens.accessToken;
}

/** A valid Strava access token for this user, refreshing + persisting if expired. */
export async function getValidStravaToken(userId: string): Promise<string> {
  const t = await readTokens("strava_tokens", userId);
  if (!t) throw new Error("Strava not connected for this user.");
  if (Date.now() < t.expiresAt) return t.access;

  const res = await fetch("https://www.strava.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.stravaClientId(),
      client_secret: env.stravaClientSecret(),
      grant_type: "refresh_token",
      refresh_token: t.refresh,
    }),
  });
  if (!res.ok) {
    throw new Error(`Strava token refresh failed (${res.status}): ${await res.text()}`);
  }
  const j = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_at: number; // epoch seconds
  };
  const tokens = {
    accessToken: j.access_token,
    refreshToken: j.refresh_token,
    expiresAt: j.expires_at * 1000,
  };
  await saveStravaTokens(userId, tokens);
  return tokens.accessToken;
}
