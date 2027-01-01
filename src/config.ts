import { existsSync } from "node:fs";
import path from "node:path";

// import.meta.dirname is undefined when this module is bundled into the Next server
// build (rather than run directly by tsx), and path.resolve throws on undefined — fall
// back to cwd. These file paths are only ever read by the CLI; the web app never uses them.
const moduleDir = import.meta.dirname ?? process.cwd();

const envPath = path.resolve(moduleDir, "..", ".env");
try {
  if (existsSync(envPath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(envPath);
  }
} catch {
  // Env already provided by the host (e.g. Vercel) — nothing to load from a file.
}

export const config = {
  spotifyClientId: process.env.SPOTIFY_CLIENT_ID ?? "",
  getSongBpmApiKey: process.env.GETSONGBPM_API_KEY || undefined,
  lastfmApiKey: process.env.LASTFM_API_KEY || undefined,
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || undefined,
  geminiApiKey: process.env.GEMINI_API_KEY || undefined,
  geminiModel: process.env.GEMINI_MODEL || "gemini-3.5-flash",
  redirectUri: "http://127.0.0.1:8888/callback",
  callbackPort: 8888,
  tokenFile: path.resolve(moduleDir, "..", ".spotify-tokens.json"),
  dbFile: path.resolve(moduleDir, "..", "bpm-cache.sqlite"),
  scopes: [
    "user-library-read",
    "user-top-read",
    "playlist-read-private",
    "playlist-modify-private",
    "playlist-modify-public",
    // Post-run learning: read what was actually played during a run to demote skips.
    "user-read-recently-played",
  ].join(" "),

  stravaClientId: process.env.STRAVA_CLIENT_ID ?? "",
  stravaClientSecret: process.env.STRAVA_CLIENT_SECRET ?? "",
  stravaRedirectUri: "http://127.0.0.1:8889/callback",
  stravaCallbackPort: 8889,
  stravaTokenFile: path.resolve(moduleDir, "..", ".strava-tokens.json"),
  stravaScopes: "read,activity:read_all",
};

export function requireClientId(): string {
  if (!config.spotifyClientId) {
    console.error(
      "Missing SPOTIFY_CLIENT_ID. Copy .env.example to .env and fill it in.\n" +
        "Create an app at https://developer.spotify.com/dashboard with redirect URI http://127.0.0.1:8888/callback",
    );
    process.exit(1);
  }
  return config.spotifyClientId;
}

export function requireStravaCreds(): { clientId: string; clientSecret: string } {
  if (!config.stravaClientId || !config.stravaClientSecret) {
    console.error(
      "Missing STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET. Add them to .env.\n" +
        "Create an app at https://www.strava.com/settings/api with Authorization Callback Domain: 127.0.0.1",
    );
    process.exit(1);
  }
  return { clientId: config.stravaClientId, clientSecret: config.stravaClientSecret };
}
