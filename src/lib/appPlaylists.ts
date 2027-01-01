/**
 * Tracks public playlists created in the app's service account (option-2 for anonymous visitors),
 * so the prune cron can delete ones past the retention window. Spotify's API exposes no creation
 * date on playlists, so we record it ourselves. See /api/cron/prune-playlists.
 */
import { getSql } from "./db";

export async function recordAppPlaylist(id: string): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO app_playlists (spotify_playlist_id) VALUES (${id})
    ON CONFLICT (spotify_playlist_id) DO NOTHING
  `;
}

/** Ids of app playlists older than `days` (capped per run so one cron call stays bounded). */
export async function expiredAppPlaylistIds(days: number): Promise<string[]> {
  const sql = getSql();
  const rows = (await sql`
    SELECT spotify_playlist_id FROM app_playlists
    WHERE created_at < now() - make_interval(days => ${days})
    LIMIT 200
  `) as { spotify_playlist_id: string }[];
  return rows.map((r) => r.spotify_playlist_id);
}

export async function forgetAppPlaylists(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const sql = getSql();
  await sql`DELETE FROM app_playlists WHERE spotify_playlist_id = ANY(${ids})`;
}
