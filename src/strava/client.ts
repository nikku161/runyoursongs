import { getAccessToken } from "./auth.ts";

const API_BASE = "https://www.strava.com/api/v3";

/** GET against the Strava API with auth and 429 retry (rate limits: ~100/15min, 1000/day on new apps). */
export async function stravaGet<T>(path: string): Promise<T> {
  const url = path.startsWith("http") ? path : `${API_BASE}${path}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const token = await getAccessToken();
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 429) {
      console.log("Rate limited by Strava, waiting 60s (limits: ~100/15min, 1000/day)...");
      await new Promise((r) => setTimeout(r, 60_000));
      continue;
    }
    if (!res.ok) {
      throw new Error(`Strava GET ${url} failed (${res.status}): ${await res.text()}`);
    }
    return (await res.json()) as T;
  }
  throw new Error(`Strava GET ${url}: still rate limited after retries`);
}
