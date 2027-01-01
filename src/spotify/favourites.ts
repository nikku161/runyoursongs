import { spotifyGet } from "./client.ts";

/**
 * The runner's actual most-played tracks. Karageorghis's framework weights "personal
 * association" as a primary driver of music's motivational quality — familiar, loved
 * music outperforms objectively "motivational" music. This is the strongest
 * personalisation signal available, and /me/top/tracks still works in Development Mode.
 */

export interface Favourites {
  /** spotifyId -> affinity 0-1 (1 = top of the long-term list). */
  affinity: Map<string, number>;
  /** Ordered best-first, for the "guaranteed favourites" slots. */
  rankedIds: string[];
}

interface ApiTrack {
  id: string;
  name: string;
}

const TIME_RANGES = [
  // Recent listening is weighted highest — what they love *now* motivates most.
  { range: "short_term", weight: 1.0 },
  { range: "medium_term", weight: 0.85 },
  { range: "long_term", weight: 0.7 },
] as const;

export async function fetchFavourites(): Promise<Favourites> {
  const scores = new Map<string, number>();

  for (const { range, weight } of TIME_RANGES) {
    try {
      const page = await spotifyGet<{ items: ApiTrack[] }>(
        `/me/top/tracks?limit=50&time_range=${range}`,
      );
      page.items.forEach((track, index) => {
        // Rank decay: #1 counts far more than #50.
        const rankScore = 1 - index / page.items.length;
        scores.set(track.id, (scores.get(track.id) ?? 0) + rankScore * weight);
      });
    } catch {
      // One failing time range shouldn't lose the others.
    }
  }

  const maxScore = Math.max(1e-9, ...scores.values());
  const affinity = new Map([...scores].map(([id, s]) => [id, s / maxScore]));
  const rankedIds = [...affinity.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);

  return { affinity, rankedIds };
}
