import { getCachedTag, putCachedTag } from "./tagCache.ts";
import { lookupTrackGenre } from "./itunesGenre.ts";

interface TrackForGenre {
  id: string;
  name: string;
  artist: string;
}

/** Resolves a genre string per track (cached forever). Pacing is polite to a free, keyless API. */
export async function resolveGenres(tracks: TrackForGenre[]): Promise<Map<string, string | null>> {
  const result = new Map<string, string | null>();
  const misses: TrackForGenre[] = [];

  for (const t of tracks) {
    const cached = getCachedTag(`track:${t.id}`);
    if (cached !== undefined) {
      result.set(t.id, cached);
    } else {
      misses.push(t);
    }
  }

  if (misses.length > 0) {
    console.log(`Looking up genre for ${misses.length} tracks via iTunes...`);
    for (let i = 0; i < misses.length; i++) {
      const t = misses[i];
      const genre = await lookupTrackGenre(t.name, t.artist.split(",")[0]);
      putCachedTag(`track:${t.id}`, genre);
      result.set(t.id, genre);
      if ((i + 1) % 25 === 0 || i === misses.length - 1) {
        console.log(`  ${i + 1}/${misses.length} genres resolved...`);
      }
      await new Promise((r) => setTimeout(r, 350));
    }
  }

  return result;
}
