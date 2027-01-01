import { getCachedMoodTags, putCachedMoodTags } from "./tagCache.ts";
import { lookupMoodTags, lastfmEnabled } from "./lastfm.ts";

interface TrackForTags {
  id: string;
  name: string;
  artist: string;
}

/** Resolves Last.fm mood/occasion tags per track (cached forever). No-op if no API key configured. */
export async function resolveMoodTags(tracks: TrackForTags[]): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  if (!lastfmEnabled()) return result;

  const misses: TrackForTags[] = [];
  for (const t of tracks) {
    const cached = getCachedMoodTags(`track:${t.id}`);
    if (cached !== undefined) {
      result.set(t.id, cached);
    } else {
      misses.push(t);
    }
  }

  if (misses.length > 0) {
    console.log(`Looking up mood tags for ${misses.length} tracks via Last.fm...`);
    for (let i = 0; i < misses.length; i++) {
      const t = misses[i];
      const tags = await lookupMoodTags(t.name, t.artist.split(",")[0]);
      putCachedMoodTags(`track:${t.id}`, tags);
      result.set(t.id, tags);
      if ((i + 1) % 25 === 0 || i === misses.length - 1) {
        console.log(`  ${i + 1}/${misses.length} tag lookups done...`);
      }
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  return result;
}
