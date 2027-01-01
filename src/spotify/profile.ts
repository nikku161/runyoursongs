import { spotifyGet } from "./client.ts";

export interface SpotifyProfile {
  /** The largest profile image Spotify returns, or null when the user has none. */
  photoUrl: string | null;
  displayName: string | null;
}

interface ApiMe {
  display_name?: string | null;
  images?: { url: string; height: number | null; width: number | null }[];
}

/**
 * The connected Spotify user's public profile (display name + avatar) from `/me`. Used as the
 * portrait on the runner card. Spotify returns images largest-first, but we pick the max by area
 * defensively. Runs inside runWithEngineAuth({ spotifyToken }).
 */
export async function fetchSpotifyProfile(): Promise<SpotifyProfile> {
  const me = await spotifyGet<ApiMe>("/me");
  const best = (me.images ?? [])
    .filter((i) => !!i.url)
    .sort((a, b) => (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0))[0];
  return { photoUrl: best?.url ?? null, displayName: me.display_name ?? null };
}
