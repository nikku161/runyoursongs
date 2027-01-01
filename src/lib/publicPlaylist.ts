/**
 * Reads a PUBLIC Spotify playlist's tracks with **no credentials** — by parsing the
 * public embed page's __NEXT_DATA__ hydration JSON. This is what powers option 2
 * (paste a playlist): no OAuth, no client secret, no user login.
 *
 * Caveat: this is unofficial (Spotify's embed internals, not the documented API), so it
 * can break if they change the markup. It only works for public playlists.
 */

export interface PublicPlaylistTrack {
  id: string;
  name: string;
  artist: string;
}

export interface PublicPlaylist {
  name: string;
  tracks: PublicPlaylistTrack[];
}

/** Accepts a full URL, a spotify:playlist:… uri, or a bare id. */
export function parsePlaylistId(input: string): string {
  const m = /playlist[/:]([A-Za-z0-9]+)/.exec(input);
  return m ? m[1] : input.trim();
}

function collectTracks(node: unknown, out: Map<string, PublicPlaylistTrack>): void {
  if (Array.isArray(node)) {
    for (const n of node) collectTracks(n, out);
    return;
  }
  if (node && typeof node === "object") {
    const o = node as Record<string, unknown>;
    const uri = o.uri;
    if (typeof uri === "string" && uri.startsWith("spotify:track:")) {
      const id = uri.slice("spotify:track:".length);
      const name = typeof o.title === "string" ? o.title : "";
      const artist = typeof o.subtitle === "string" ? o.subtitle : "";
      if (id && name && !out.has(id)) out.set(id, { id, name, artist });
    }
    for (const v of Object.values(o)) collectTracks(v, out);
  }
}

/**
 * Just the playlist's cover art + name, no track parsing — for the share "Cover" card.
 * Keyless (same embed source as readPublicPlaylist). Returns null if it can't be resolved,
 * so the caller can fall back gracefully.
 */
export async function readPlaylistCover(input: string): Promise<{ name: string; coverUrl: string } | null> {
  try {
    const id = parsePlaylistId(input);
    const res = await fetch(`https://open.spotify.com/embed/playlist/${id}`, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const html = await res.text();
    const m = /<script id="__NEXT_DATA__" type="application\/json">(.+?)<\/script>/s.exec(html);
    if (!m) return null;
    const data = JSON.parse(m[1]) as Record<string, unknown>;
    // props.pageProps.state.data.entity.{title, coverArt.sources[].url}
    const entity = (((((data.props as Record<string, unknown>)?.pageProps as Record<string, unknown>)
      ?.state as Record<string, unknown>)?.data as Record<string, unknown>)?.entity ?? {}) as Record<string, unknown>;
    const sources = ((entity.coverArt as Record<string, unknown>)?.sources ?? []) as { url?: string }[];
    const coverUrl = sources.map((s) => s.url).filter(Boolean).pop();
    if (!coverUrl) return null;
    const name = typeof entity.title === "string" && entity.title ? entity.title : "Playlist";
    return { name, coverUrl };
  } catch {
    return null;
  }
}

export async function readPublicPlaylist(input: string): Promise<PublicPlaylist> {
  const id = parsePlaylistId(input);
  const res = await fetch(`https://open.spotify.com/embed/playlist/${id}`, {
    headers: { "User-Agent": "Mozilla/5.0" },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    throw new Error(`Couldn't load playlist ${id} (${res.status}) — make sure it's public.`);
  }
  const html = await res.text();

  const m = /<script id="__NEXT_DATA__" type="application\/json">(.+?)<\/script>/s.exec(html);
  if (!m) throw new Error("Playlist data not found — Spotify may have changed the embed format.");

  const json = m[1];
  const data = JSON.parse(json) as unknown;

  const tracks = new Map<string, PublicPlaylistTrack>();
  collectTracks(data, tracks);
  if (tracks.size === 0) {
    throw new Error("No tracks found — is the playlist public and non-empty?");
  }

  // The playlist's own title is the first "title" in the hydration payload.
  const nameMatch = /"title":"([^"]*)"/.exec(json);
  const name = nameMatch ? nameMatch[1] : "Playlist";

  return { name, tracks: [...tracks.values()] };
}
