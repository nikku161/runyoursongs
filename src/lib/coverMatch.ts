/**
 * For the share "Cover" card: from a pasted public playlist, pick the single track whose BPM best
 * fits the run's cadence (allowing half/double-time), and resolve that track's album art. All keyless
 * (playlist embed + ReccoBeats + Spotify oEmbed). Results are memo-cached briefly so re-rendering the
 * preview doesn't re-run the (heavier) BPM lookup each time.
 */
import { readPublicPlaylist, parsePlaylistId } from "@/lib/publicPlaylist";
import { reccoBeatsFeatures } from "@/bpm/reccobeats";

export interface MatchedTrack {
  name: string;
  artist: string;
  bpm: number;
  coverUrl: string;
}

const MAX_TRACKS = 60; // cap BPM lookups for big playlists
const TOLERANCE = 14; // max |effective bpm - cadence| to count as a match
const TTL_MS = 10 * 60 * 1000;

const cache = new Map<string, { at: number; value: MatchedTrack | null }>();

/** Distance from a track BPM to a target cadence, allowing the runner to stride at half/double time. */
function effDist(bpm: number, cadence: number): number {
  return Math.min(Math.abs(bpm - cadence), Math.abs(bpm * 2 - cadence), Math.abs(bpm / 2 - cadence));
}

/** The album art + title for a single Spotify track, via its keyless oEmbed. */
async function trackArt(id: string): Promise<string | null> {
  try {
    const res = await fetch(`https://open.spotify.com/oembed?url=https://open.spotify.com/track/${id}`, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { thumbnail_url?: string };
    return data.thumbnail_url ?? null;
  } catch {
    return null;
  }
}

export async function matchTrackToCadence(
  playlistInput: string,
  cadence: number | null,
): Promise<MatchedTrack | null> {
  if (!cadence || cadence < 100 || cadence > 260) return null; // no usable cadence → caller falls back

  const key = `${parsePlaylistId(playlistInput)}:${Math.round(cadence)}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  let value: MatchedTrack | null = null;
  try {
    const playlist = await readPublicPlaylist(playlistInput);
    const tracks = playlist.tracks.slice(0, MAX_TRACKS);
    const features = await reccoBeatsFeatures(tracks.map((t) => t.id));

    let best: { track: (typeof tracks)[number]; bpm: number; dist: number } | null = null;
    for (const t of tracks) {
      const bpm = features.get(t.id)?.bpm;
      if (!bpm) continue;
      const dist = effDist(bpm, cadence);
      if (!best || dist < best.dist) best = { track: t, bpm, dist };
    }

    if (best && best.dist <= TOLERANCE) {
      const coverUrl = await trackArt(best.track.id);
      if (coverUrl) {
        value = { name: best.track.name, artist: best.track.artist, bpm: Math.round(best.bpm), coverUrl };
      }
    }
  } catch {
    value = null;
  }

  cache.set(key, { at: Date.now(), value });
  return value;
}
