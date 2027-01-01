import { spotifyGet } from "./client.ts";
import { getCachedTag, putCachedTag } from "../tags/tagCache.ts";
import { lookupArtistGenre } from "../tags/itunesGenre.ts";

interface ApiArtist {
  id: string;
  name: string;
}

export interface ListenerPersona {
  /** Lowercased artist names from your top-artists list, for a familiarity/affinity boost. */
  topArtistNames: Set<string>;
  /** Genres among your top artists, most frequent first (via iTunes — Spotify no longer exposes this). */
  topGenres: { genre: string; count: number }[];
}

/**
 * Builds a lightweight taste profile from Spotify's top-artists endpoint (still works
 * in Development Mode, unlike the batch /artists endpoint). Genre comes from iTunes
 * per artist since Spotify's own artist genres field has been removed.
 */
export async function buildPersona(timeRange: "short_term" | "medium_term" | "long_term" = "medium_term"): Promise<ListenerPersona> {
  // Single page only (50 is Spotify's max per-request limit) — NOT spotifyGetAll,
  // which would follow "next" through the user's entire top-artists history and
  // trigger an iTunes lookup per artist for however many hundreds that turns out to be.
  const page = await spotifyGet<{ items: ApiArtist[] }>(`/me/top/artists?limit=50&time_range=${timeRange}`);
  const artists = page.items;
  const topArtistNames = new Set(artists.map((a) => a.name.toLowerCase()));

  const genreCounts = new Map<string, number>();
  for (const artist of artists) {
    const key = `artist:${artist.name.toLowerCase()}`;
    let genre = getCachedTag(key);
    if (genre === undefined) {
      genre = await lookupArtistGenre(artist.name);
      putCachedTag(key, genre);
      await new Promise((r) => setTimeout(r, 350));
    }
    if (genre) genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1);
  }

  const topGenres = [...genreCounts.entries()]
    .map(([genre, count]) => ({ genre, count }))
    .sort((a, b) => b.count - a.count);

  return { topArtistNames, topGenres };
}
