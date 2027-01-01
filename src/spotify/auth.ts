import { createServer } from "node:http";
import { randomBytes, createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { exec } from "node:child_process";
import { config, requireClientId } from "../config.ts";
import { engineAuth } from "../engine/authContext.ts";

interface StoredTokens {
  access_token: string;
  refresh_token: string;
  expires_at: number; // epoch ms
}

function base64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function loadTokens(): StoredTokens | null {
  if (!existsSync(config.tokenFile)) return null;
  return JSON.parse(readFileSync(config.tokenFile, "utf8"));
}

function saveTokens(t: StoredTokens): void {
  writeFileSync(config.tokenFile, JSON.stringify(t, null, 2));
}

async function tokenRequest(params: Record<string, string>): Promise<StoredTokens> {
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: requireClientId(), ...params }),
  });
  if (!res.ok) {
    throw new Error(`Token request failed (${res.status}): ${await res.text()}`);
  }
  const json = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };
  const stored: StoredTokens = {
    access_token: json.access_token,
    // Spotify may omit refresh_token on refresh responses; keep the old one.
    refresh_token: json.refresh_token ?? loadTokens()?.refresh_token ?? "",
    expires_at: Date.now() + (json.expires_in - 60) * 1000,
  };
  saveTokens(stored);
  return stored;
}

/** Interactive PKCE login: opens the browser, waits for the callback. */
export async function login(): Promise<StoredTokens> {
  const clientId = requireClientId();
  const verifier = base64url(randomBytes(64));
  const challenge = base64url(createHash("sha256").update(verifier).digest());
  const state = base64url(randomBytes(16));

  const authUrl = new URL("https://accounts.spotify.com/authorize");
  authUrl.search = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: config.redirectUri,
    scope: config.scopes,
    code_challenge_method: "S256",
    code_challenge: challenge,
    state,
  }).toString();

  const code = await new Promise<string>((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", `http://127.0.0.1:${config.callbackPort}`);
      if (url.pathname !== "/callback") {
        res.writeHead(404).end();
        return;
      }
      const err = url.searchParams.get("error");
      const returnedState = url.searchParams.get("state");
      const authCode = url.searchParams.get("code");
      if (err || returnedState !== state || !authCode) {
        res.writeHead(400, { "Content-Type": "text/plain" });
        res.end(`Login failed: ${err ?? "bad state/code"}. You can close this tab.`);
        server.close();
        reject(new Error(`Spotify auth failed: ${err ?? "bad state/code"}`));
        return;
      }
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("Spotify connected! You can close this tab and return to the terminal.");
      server.close();
      resolve(authCode);
    });
    server.listen(config.callbackPort, "127.0.0.1", () => {
      console.log("Opening browser for Spotify login...");
      console.log(`If it doesn't open, visit:\n${authUrl.toString()}\n`);
      exec(`open "${authUrl.toString()}"`);
    });
    server.on("error", reject);
  });

  return tokenRequest({
    grant_type: "authorization_code",
    code,
    redirect_uri: config.redirectUri,
    code_verifier: verifier,
  });
}

/** Returns a valid access token, refreshing or prompting login as needed. */
export async function getAccessToken(): Promise<string> {
  // Web path: use the per-request token injected via AsyncLocalStorage — no file read.
  const injected = engineAuth.getStore()?.spotifyToken;
  if (injected) return injected;

  const stored = loadTokens();
  if (!stored) {
    return (await login()).access_token;
  }
  if (Date.now() < stored.expires_at) {
    return stored.access_token;
  }
  try {
    const refreshed = await tokenRequest({
      grant_type: "refresh_token",
      refresh_token: stored.refresh_token,
    });
    return refreshed.access_token;
  } catch {
    console.log("Token refresh failed; starting fresh login.");
    return (await login()).access_token;
  }
}
