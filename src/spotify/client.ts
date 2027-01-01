import { getAccessToken } from "./auth.ts";

const API_BASE = "https://api.spotify.com/v1";

/**
 * Inspect a 429 response. Per Spotify's guidance, a 429 whose body reason is
 * QUOTA_EXCEEDED means stop calling the endpoint — do NOT retry automatically.
 * Any other 429 returns the Retry-After wait (ms) so the caller can back off.
 */
async function rateLimitWaitMs(res: Response): Promise<number> {
  let reason = "";
  try {
    const body = (await res.clone().json()) as { reason?: string; error?: { reason?: string } };
    reason = body.error?.reason ?? body.reason ?? "";
  } catch {
    // Empty or non-JSON body — treat as an ordinary rate limit.
  }
  if (reason === "QUOTA_EXCEEDED") {
    throw new Error("Spotify 429 QUOTA_EXCEEDED — stopping, not retrying (shared Personal-tier quota).");
  }
  return (Number(res.headers.get("Retry-After")) || 2) * 1000;
}

/** GET against the Spotify API with auth and 429 retry. `pathOrUrl` may be a full `next` URL. */
export async function spotifyGet<T>(pathOrUrl: string): Promise<T> {
  const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${API_BASE}${pathOrUrl}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const token = await getAccessToken();
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 429) {
      const wait = await rateLimitWaitMs(res);
      console.log(`Rate limited by Spotify, waiting ${wait / 1000}s...`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    if (!res.ok) {
      throw new Error(`Spotify GET ${url} failed (${res.status}): ${await res.text()}`);
    }
    return (await res.json()) as T;
  }
  throw new Error(`Spotify GET ${url}: still rate limited after retries`);
}

/** POST against the Spotify API with auth, JSON body, and 429 retry. */
export async function spotifyPost<T>(path: string, body: unknown): Promise<T> {
  const url = `${API_BASE}${path}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const token = await getAccessToken();
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.status === 429) {
      const wait = await rateLimitWaitMs(res);
      console.log(`Rate limited by Spotify, waiting ${wait / 1000}s...`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    if (!res.ok) {
      throw new Error(`Spotify POST ${url} failed (${res.status}): ${await res.text()}`);
    }
    return (await res.json()) as T;
  }
  throw new Error(`Spotify POST ${url}: still rate limited after retries`);
}

/** PUT against the Spotify API with auth, JSON body, and 429 retry. */
export async function spotifyPut<T>(path: string, body: unknown): Promise<T> {
  const url = `${API_BASE}${path}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const token = await getAccessToken();
    const res = await fetch(url, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.status === 429) {
      const wait = await rateLimitWaitMs(res);
      console.log(`Rate limited by Spotify, waiting ${wait / 1000}s...`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    if (!res.ok) {
      throw new Error(`Spotify PUT ${url} failed (${res.status}): ${await res.text()}`);
    }
    // Some PUT endpoints (e.g. replacing playlist items) return 200 with a snapshot_id,
    // others may return empty; guard against non-JSON bodies.
    const text = await res.text();
    return (text ? JSON.parse(text) : {}) as T;
  }
  throw new Error(`Spotify PUT ${url}: still rate limited after retries`);
}

/** DELETE against the Spotify API with auth and 429 retry. */
export async function spotifyDelete(path: string, body?: unknown): Promise<void> {
  const url = `${API_BASE}${path}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const token = await getAccessToken();
    const res = await fetch(url, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429) {
      const wait = await rateLimitWaitMs(res);
      console.log(`Rate limited by Spotify, waiting ${wait / 1000}s...`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    if (!res.ok) {
      throw new Error(`Spotify DELETE ${url} failed (${res.status}): ${await res.text()}`);
    }
    return;
  }
  throw new Error(`Spotify DELETE ${url}: still rate limited after retries`);
}

interface Paged<T> {
  items: T[];
  next: string | null;
}

/** Follows `next` links until exhausted. */
export async function spotifyGetAll<T>(firstPath: string): Promise<T[]> {
  const all: T[] = [];
  let next: string | null = firstPath;
  while (next) {
    const page: Paged<T> = await spotifyGet<Paged<T>>(next);
    all.push(...page.items);
    next = page.next;
  }
  return all;
}
