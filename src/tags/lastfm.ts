/**
 * Last.fm — real listener-voted mood/occasion tags ("workout", "chill", "party",
 * "sad", "romantic"...), a finer signal than genre for telling apart two tracks in
 * the same broad genre that don't actually suit the same kind of run.
 */
import { config } from "../config.ts";

const BASE = "https://ws.audioscrobbler.com/2.0/";

interface LastfmTag {
  name: string;
  count: number;
}

export function lastfmEnabled(): boolean {
  return Boolean(config.lastfmApiKey);
}

async function getTopTags(method: string, params: Record<string, string>): Promise<LastfmTag[]> {
  const url = new URL(BASE);
  url.search = new URLSearchParams({
    method,
    api_key: config.lastfmApiKey ?? "",
    format: "json",
    ...params,
  }).toString();

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url.toString());
      if (res.status === 429) {
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      if (!res.ok) return [];
      const json = (await res.json()) as { toptags?: { tag?: LastfmTag[] | LastfmTag } };
      const tag = json.toptags?.tag;
      if (!tag) return [];
      return Array.isArray(tag) ? tag : [tag];
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  return [];
}

/** Top tags for a track; falls back to the artist's top tags if the track itself has none. */
export async function lookupMoodTags(title: string, artist: string): Promise<string[]> {
  if (!lastfmEnabled()) return [];
  const trackTags = await getTopTags("track.gettoptags", { artist, track: title });
  const source = trackTags.length > 0 ? trackTags : await getTopTags("artist.gettoptags", { artist });
  return source
    .slice(0, 10)
    .map((t) => t.name.toLowerCase())
    .filter((name) => name.length > 0);
}
