import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { exec } from "node:child_process";
import { config, requireStravaCreds } from "../config.ts";
import { engineAuth } from "../engine/authContext.ts";

interface StoredTokens {
  access_token: string;
  refresh_token: string;
  expires_at: number; // epoch seconds, as Strava returns it
}

function loadTokens(): StoredTokens | null {
  if (!existsSync(config.stravaTokenFile)) return null;
  return JSON.parse(readFileSync(config.stravaTokenFile, "utf8"));
}

function saveTokens(t: StoredTokens): void {
  writeFileSync(config.stravaTokenFile, JSON.stringify(t, null, 2));
}

async function tokenRequest(params: Record<string, string>): Promise<StoredTokens> {
  const { clientId, clientSecret } = requireStravaCreds();
  const res = await fetch("https://www.strava.com/oauth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...params }),
  });
  if (!res.ok) {
    throw new Error(`Strava token request failed (${res.status}): ${await res.text()}`);
  }
  const json = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_at: number;
  };
  const stored: StoredTokens = json;
  saveTokens(stored);
  return stored;
}

/** Interactive OAuth login: opens the browser, waits for the callback. */
export async function login(): Promise<StoredTokens> {
  const { clientId } = requireStravaCreds();

  const authUrl = new URL("https://www.strava.com/oauth/authorize");
  authUrl.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: config.stravaRedirectUri,
    response_type: "code",
    approval_prompt: "auto",
    scope: config.stravaScopes,
  }).toString();

  const code = await new Promise<string>((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", `http://127.0.0.1:${config.stravaCallbackPort}`);
      if (url.pathname !== "/callback") {
        res.writeHead(404).end();
        return;
      }
      const err = url.searchParams.get("error");
      const authCode = url.searchParams.get("code");
      if (err || !authCode) {
        res.writeHead(400, { "Content-Type": "text/plain" });
        res.end(`Login failed: ${err ?? "no code returned"}. You can close this tab.`);
        server.close();
        reject(new Error(`Strava auth failed: ${err ?? "no code returned"}`));
        return;
      }
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("Strava connected! You can close this tab and return to the terminal.");
      server.close();
      resolve(authCode);
    });
    server.listen(config.stravaCallbackPort, "127.0.0.1", () => {
      console.log("Opening browser for Strava login...");
      console.log(`If it doesn't open, visit:\n${authUrl.toString()}\n`);
      exec(`open "${authUrl.toString()}"`);
    });
    server.on("error", reject);
  });

  return tokenRequest({ grant_type: "authorization_code", code });
}

/** Returns a valid access token, refreshing or prompting login as needed. */
export async function getAccessToken(): Promise<string> {
  // Web path: use the per-request token injected via AsyncLocalStorage — no file read.
  const injected = engineAuth.getStore()?.stravaToken;
  if (injected) return injected;

  const stored = loadTokens();
  if (!stored) {
    return (await login()).access_token;
  }
  if (Date.now() / 1000 < stored.expires_at) {
    return stored.access_token;
  }
  const refreshed = await tokenRequest({
    grant_type: "refresh_token",
    refresh_token: stored.refresh_token,
  });
  return refreshed.access_token;
}
