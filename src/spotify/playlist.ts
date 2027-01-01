import { spotifyGetAll, spotifyPost, spotifyPut, spotifyDelete } from "./client.ts";

export interface CreatedPlaylist {
  id: string;
  url: string;
}

interface MyPlaylist {
  id: string;
  name: string;
  external_urls: { spotify: string };
}

/** Finds a playlist owned by the current user with an exact name match, if any. */
export async function findPlaylistByName(name: string): Promise<CreatedPlaylist | null> {
  const playlists = await spotifyGetAll<MyPlaylist>("/me/playlists?limit=50");
  const match = playlists.find((p) => p.name === name);
  return match ? { id: match.id, url: match.external_urls.spotify } : null;
}

export async function createPlaylist(
  name: string,
  description: string,
  isPublic = false,
): Promise<CreatedPlaylist> {
  // POST /users/{user_id}/playlists was removed for Development Mode apps in Spotify's
  // February 2026 Web API migration; POST /me/playlists is the replacement.
  // isPublic=true is used for the app-account playlists anonymous visitors save into their library.
  const res = await spotifyPost<{ id: string; external_urls: { spotify: string } }>(
    "/me/playlists",
    { name, description, public: isPublic },
  );
  return { id: res.id, url: res.external_urls.spotify };
}

/** Adds tracks to a playlist, chunked to Spotify's 100-per-request limit. */
export async function addTracksToPlaylist(playlistId: string, trackIds: string[]): Promise<void> {
  for (let i = 0; i < trackIds.length; i += 100) {
    const batch = trackIds.slice(i, i + 100);
    await spotifyPost(`/playlists/${playlistId}/items`, {
      uris: batch.map((id) => `spotify:track:${id}`),
    });
  }
}

/** Replaces a playlist's entire contents with the given tracks, in the given order (chunked past 100). */
export async function replacePlaylistItems(playlistId: string, trackIds: string[]): Promise<void> {
  const uris = trackIds.map((id) => `spotify:track:${id}`);
  const first = uris.slice(0, 100);
  await spotifyPut(`/playlists/${playlistId}/items`, { uris: first });
  if (uris.length > 100) {
    await addTracksToPlaylist(playlistId, trackIds.slice(100));
  }
}

/** Updates a playlist's name/description — used so the description stays fresh on every regeneration. */
export async function updatePlaylistDetails(
  playlistId: string,
  name: string,
  description: string,
): Promise<void> {
  await spotifyPut(`/playlists/${playlistId}`, { name, description });
}

/**
 * Creates the playlist if a same-named one doesn't already exist for this user,
 * otherwise replaces its contents — keeps re-running the generator from piling up
 * duplicate playlists every time. Description is refreshed either way, since it
 * carries per-generation info (dominant genre, cadence match) that can change.
 */
export async function createOrUpdatePlaylist(
  name: string,
  description: string,
  trackIds: string[],
): Promise<{ playlist: CreatedPlaylist; wasUpdate: boolean }> {
  const existing = await findPlaylistByName(name);
  if (existing) {
    await replacePlaylistItems(existing.id, trackIds);
    await updatePlaylistDetails(existing.id, name, description);
    return { playlist: existing, wasUpdate: true };
  }
  const created = await createPlaylist(name, description);
  await addTracksToPlaylist(created.id, trackIds);
  return { playlist: created, wasUpdate: false };
}

/**
 * Unfollowing your own playlist removes it from your library — Spotify's API has no hard delete.
 * The old DELETE /playlists/{id}/followers was removed in the Feb 2026 platform security update;
 * the consolidated DELETE /me/library takes the playlist URI in a `uris` query param (no body)
 * and needs the playlist-modify-public scope, which this app already requests.
 */
export async function deletePlaylist(playlistId: string): Promise<void> {
  await spotifyDelete(`/me/library?uris=spotify:playlist:${playlistId}`);
}
