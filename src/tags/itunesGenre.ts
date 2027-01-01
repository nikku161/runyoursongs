/**
 * iTunes Search API — free, keyless, returns a real genre string per track/artist.
 * This is the substitute for Spotify's own artist "genres" field, which Spotify has
 * removed from its API entirely (confirmed empty on both /artists/{id} and
 * /me/top/artists as of this writing — not a Development Mode restriction, just gone).
 */
const BASE = "https://itunes.apple.com/search";

interface ITunesResult {
  primaryGenreName?: string;
}

async function search(term: string, entity: string): Promise<ITunesResult | null> {
  const url = `${BASE}?term=${encodeURIComponent(term)}&entity=${entity}&limit=1`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url);
      if (res.status === 403 || res.status === 503) {
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      if (!res.ok) return null;
      const json = (await res.json()) as { results: ITunesResult[] };
      return json.results[0] ?? null;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  return null;
}

export async function lookupTrackGenre(title: string, artist: string): Promise<string | null> {
  const result = await search(`${title} ${artist}`, "song");
  return result?.primaryGenreName ?? null;
}

export async function lookupArtistGenre(artistName: string): Promise<string | null> {
  const result = await search(artistName, "musicArtist");
  return result?.primaryGenreName ?? null;
}
