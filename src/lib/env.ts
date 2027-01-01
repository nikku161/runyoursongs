/**
 * Server-side environment access for the web app.
 *
 * Every getter throws at *request* time (not import/build time) if the var is
 * missing, so `next build` never fails just because secrets aren't present in
 * the build environment.
 */

function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

/** Public base URL, no trailing slash. Defaults to the local dev server. */
export function appUrl(): string {
  return (process.env.APP_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
}

export function spotifyRedirectUri(): string {
  return `${appUrl()}/api/auth/spotify/callback`;
}

export function stravaRedirectUri(): string {
  return `${appUrl()}/api/auth/strava/callback`;
}

/** Redirect URI for option-3 (bring-your-own-app) Spotify OAuth. */
export const env = {
  spotifyClientId: () => req("SPOTIFY_CLIENT_ID"),
  spotifyClientSecret: () => req("SPOTIFY_CLIENT_SECRET"),
  stravaClientId: () => req("STRAVA_CLIENT_ID"),
  stravaClientSecret: () => req("STRAVA_CLIENT_SECRET"),
  databaseUrl: () => req("DATABASE_URL"),
  tokenEncryptionKey: () => req("TOKEN_ENCRYPTION_KEY"),
  sessionSecret: () => req("SESSION_SECRET"),
};

/** Spotify scopes, matching the CLI set in src/config.ts.
 *
 *  user-read-email used to be here so the invite waitlist could capture the account email the
 *  dashboard's User Management screen needed. The waitlist was removed in the one-path pivot and
 *  nothing reads the email any more, so asking for it would make every visitor approve handing
 *  over their email address for a feature that no longer exists. Dropped. */
export const SPOTIFY_SCOPES = [
  "user-library-read",
  "user-top-read",
  "playlist-read-private",
  "playlist-modify-private",
  "playlist-modify-public",
  "user-read-recently-played",
].join(" ");
/** Google Apps Script web-app URL that sends mail. Undefined = email disabled. */
export function appScriptWebhookUrl(): string | undefined {
  return process.env.APPSCRIPT_WEBHOOK_URL;
}
/** Shared secret the Apps Script checks before sending. */
export function appScriptSecret(): string | undefined {
  return process.env.APPSCRIPT_SECRET;
}

/**
 * The internal user id (our DB `users.id`) of the Spotify account used as the app's "service
 * account" — the one whose token creates PUBLIC playlists for anonymous option-2 visitors to
 * save. Connect that account once, then set this to its id. Undefined = feature off (anonymous
 * visitors keep the Copy-links flow). Best to use a dedicated Spotify account, not a personal one.
 */
export function appSpotifyUserId(): string | undefined {
  return process.env.APP_SPOTIFY_USER_ID;
}

/** Strava scopes — read profile + all activities for cadence analysis. */
export const STRAVA_SCOPES = "read,activity:read_all";
