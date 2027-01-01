import { randomBytes } from "node:crypto";
import { getSql } from "./db";

export interface SnapshotTrack {
  name: string;
  artist: string;
  bpm: number | null;
  vibe: string | null;
  favourite: boolean;
}

/** Everything the public /p/<slug> page needs, so it renders with no token or login. */
export interface PlaylistSnapshot {
  name: string;
  playlistUrl: string;
  runType: string;
  cadenceMin: number;
  cadenceMax: number;
  cadenceFitPct: number;
  minutes: number;
  dominantGenre: string | null;
  tracks: SnapshotTrack[];
}

/**
 * Records (or updates) a user's generated playlist for a run type. Re-generating the
 * same run type updates the row in place and keeps its original share_slug, so a link
 * already shared with friends keeps working. New rows get a fresh short slug.
 */
export async function upsertPlaylist(
  userId: string,
  runType: string,
  spotifyPlaylistId: string,
  snapshot: PlaylistSnapshot,
): Promise<{ shareSlug: string }> {
  const sql = getSql();
  const slug = randomBytes(6).toString("base64url"); // ~8 url-safe chars, used only for new rows
  const rows = (await sql`
    INSERT INTO playlists (user_id, run_type, spotify_playlist_id, share_slug, is_public, snapshot, updated_at)
    VALUES (${userId}, ${runType}, ${spotifyPlaylistId}, ${slug}, true, ${JSON.stringify(snapshot)}::jsonb, now())
    ON CONFLICT (user_id, run_type) DO UPDATE SET
      spotify_playlist_id = EXCLUDED.spotify_playlist_id,
      snapshot = EXCLUDED.snapshot,
      updated_at = now()
    RETURNING share_slug
  `) as { share_slug: string }[];
  return { shareSlug: rows[0].share_slug };
}

export async function getPlaylistBySlug(
  slug: string,
): Promise<{ isPublic: boolean; snapshot: PlaylistSnapshot } | null> {
  const sql = getSql();
  const rows = (await sql`
    SELECT is_public, snapshot FROM playlists WHERE share_slug = ${slug} LIMIT 1
  `) as { is_public: boolean; snapshot: PlaylistSnapshot | null }[];
  const r = rows[0];
  if (!r || !r.snapshot) return null;
  return { isPublic: r.is_public, snapshot: r.snapshot };
}

/** Share slugs of all public, populated playlists — for the sitemap. */
export async function getPublicShareSlugs(): Promise<string[]> {
  const sql = getSql();
  const rows = (await sql`
    SELECT share_slug FROM playlists
    WHERE is_public = true AND share_slug IS NOT NULL AND snapshot IS NOT NULL
    LIMIT 1000
  `) as { share_slug: string }[];
  return rows.map((r) => r.share_slug);
}
