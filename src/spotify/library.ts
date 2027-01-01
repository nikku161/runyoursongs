import { spotifyGet, spotifyGetAll } from "./client.ts";

export interface Track {
  id: string;
  name: string;
  artist: string;
  durationMs: number;
  /** Where we saw it: "liked" or playlist name(s). */
  sources: string[];
}

interface ApiTrack {
  id: string | null;
  name: string;
  duration_ms: number;
  is_local?: boolean;
  artists: { name: string }[];
}

interface PlaylistSummary {
  id: string | null;
  name: string | null;
  tracks: { total: number } | null;
}

function addTrack(map: Map<string, Track>, t: ApiTrack | null, source: string): void {
  // Local files and podcast episodes have no usable Spotify track id.
  // A small number of tracks come back with no name/artists at all (removed/unavailable
  // catalog entries) — not useful in a playlist, so excluded here too.
  if (!t || !t.id || t.is_local || !t.name || t.artists.length === 0) return;
  const existing = map.get(t.id);
  if (existing) {
    if (!existing.sources.includes(source)) existing.sources.push(source);
    return;
  }
  map.set(t.id, {
    id: t.id,
    name: t.name,
    artist: t.artists.map((a) => a.name).join(", "),
    durationMs: t.duration_ms,
    sources: [source],
  });
}

/** Exports the full library: liked songs + every playlist the user owns or follows. */
export async function exportLibrary(): Promise<Track[]> {
  const tracks = new Map<string, Track>();

  console.log("Fetching liked songs...");
  const liked = await spotifyGetAll<{ track: ApiTrack | null }>("/me/tracks?limit=50");
  for (const item of liked) addTrack(tracks, item.track, "liked");
  console.log(`  ${liked.length} liked songs`);

  console.log("Fetching playlists...");
  const playlists = await spotifyGetAll<PlaylistSummary>("/me/playlists?limit=50");
  console.log(`  ${playlists.length} playlists`);

  for (const pl of playlists) {
    // A small fraction of playlist entries come back with no id/tracks field at all —
    // orphaned or unavailable playlist references. Skip them rather than crash.
    if (!pl.id) {
      console.log(`  Skipping unavailable playlist entry: "${pl.name ?? "(unnamed)"}"`);
      continue;
    }
    const name = pl.name ?? "(unnamed)";
    console.log(`  Fetching "${name}" (${pl.tracks?.total ?? "?"} tracks)...`);
    try {
      // Spotify migrated /playlists/{id}/tracks -> /playlists/{id}/items on 2026-03-09;
      // the per-entry field also renamed from "track" to "item".
      const items = await spotifyGetAll<{ item: ApiTrack | null }>(
        `/playlists/${pl.id}/items?limit=100&fields=items(item(id,name,duration_ms,is_local,artists(name))),next`,
      );
      for (const item of items) addTrack(tracks, item.item, name);
    } catch (err) {
      // Some playlists (Spotify's own algorithmic ones, or others per current API
      // restrictions) only expose metadata, not contents, even to the owner.
      // Skip it and keep exporting the rest rather than aborting.
      console.log(`  Skipping "${name}": ${err instanceof Error ? err.message : err}`);
    }
  }

  return [...tracks.values()];
}

export async function whoAmI(): Promise<string> {
  const me = await spotifyGet<{ display_name: string; id: string }>("/me");
  return me.display_name || me.id;
}
