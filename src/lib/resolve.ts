/**
 * Server-side BPM / genre / vibe resolution, backed by the Postgres caches.
 *
 * The CLI's resolver.ts / classify.ts / resolveGenres.ts can't be imported here (they
 * construct SQLite on import), so this re-implements their cache-check → fetch-miss →
 * cache-put loops on the async Postgres layer, reusing the cache-free fetch helpers
 * (reccoBeatsFeatures, getSongBpm, lookupTrackGenre) verbatim.
 */
import type { Track } from "@/spotify/library";
import type { ResolvedTrack } from "@/bpm/resolver";
import { reccoBeatsFeatures } from "@/bpm/reccobeats";
import { getSongBpm, getSongBpmEnabled } from "@/bpm/getsongbpm";
import { lookupTrackGenre } from "@/tags/itunesGenre";
import type { VibeVerdict } from "@/vibe/types";
import { vibeFromFeatures } from "@/vibe/fromFeatures";
import {
  getCachedBpms,
  putCachedBpm,
  getCachedGenres,
  putCachedTag,
  getCachedVibes,
  putCachedVibe,
} from "./caches";

const EMPTY_MOOD = {
  energy: null,
  valence: null,
  danceability: null,
  acousticness: null,
  speechiness: null,
} as const;

/** Layered BPM resolution: Postgres cache (batch) → ReccoBeats (batch) → GetSongBPM. */
export async function resolveBpmWeb(tracks: Track[]): Promise<ResolvedTrack[]> {
  const cached = await getCachedBpms(tracks.map((t) => t.id));
  const out = new Map<string, ResolvedTrack>();
  const misses: Track[] = [];

  for (const t of tracks) {
    const c = cached.get(t.id);
    // A pre-mood-columns cache entry is treated as a miss so it backfills next time.
    const needsBackfill =
      !!c && c.bpm !== null && c.source === "reccobeats" && (c.energy === null || c.danceability === null);
    if (c && !needsBackfill) {
      out.set(t.id, {
        ...t,
        bpm: c.bpm,
        bpmSource: c.source,
        energy: c.energy,
        valence: c.valence,
        danceability: c.danceability,
        acousticness: c.acousticness,
        speechiness: c.speechiness,
      });
    } else {
      misses.push(t);
    }
  }

  if (misses.length > 0) {
    const recco = await reccoBeatsFeatures(misses.map((t) => t.id));
    const stillMissing: Track[] = [];
    for (const t of misses) {
      const f = recco.get(t.id);
      if (f) {
        await putCachedBpm(t.id, f.bpm, "reccobeats", f.energy, f.valence, f.danceability, f.acousticness, f.speechiness);
        out.set(t.id, {
          ...t,
          bpm: f.bpm,
          bpmSource: "reccobeats",
          energy: f.energy,
          valence: f.valence,
          danceability: f.danceability,
          acousticness: f.acousticness,
          speechiness: f.speechiness,
        });
      } else {
        stillMissing.push(t);
      }
    }

    if (stillMissing.length > 0 && getSongBpmEnabled()) {
      for (const t of stillMissing) {
        const bpm = await getSongBpm(t.name, t.artist.split(",")[0]);
        await putCachedBpm(t.id, bpm, bpm !== null ? "getsongbpm" : null);
        out.set(t.id, { ...t, bpm, bpmSource: bpm !== null ? "getsongbpm" : null, ...EMPTY_MOOD });
        await new Promise((r) => setTimeout(r, 350));
      }
    } else {
      for (const t of stillMissing) {
        await putCachedBpm(t.id, null, null);
        out.set(t.id, { ...t, bpm: null, bpmSource: null, ...EMPTY_MOOD });
      }
    }
  }

  return [...out.values()];
}

interface TrackLite {
  id: string;
  name: string;
  artist: string;
}

/** Genre per track (iTunes), Postgres-cached. */
export async function resolveGenresWeb(tracks: TrackLite[]): Promise<Map<string, string | null>> {
  const cached = await getCachedGenres(tracks.map((t) => t.id));
  const result = new Map<string, string | null>();
  const misses: TrackLite[] = [];
  for (const t of tracks) {
    if (cached.has(t.id)) result.set(t.id, cached.get(t.id)!);
    else misses.push(t);
  }
  for (const t of misses) {
    const genre = await lookupTrackGenre(t.name, t.artist.split(",")[0]);
    await putCachedTag(`track:${t.id}`, genre);
    result.set(t.id, genre);
    await new Promise((r) => setTimeout(r, 350));
  }
  return result;
}

// ─────────────────────────────── Vibe (deterministic, no LLM) ───────────────────────────────
// Spotify's Developer Terms forbid feeding Spotify content to an ML/AI model, so vibe is derived
// from ReccoBeats audio features (a third party, not Spotify data) via vibeFromFeatures, never an
// LLM. Known tracks keep their cached verdict (including older LLM-derived ones); only cache
// misses are classified, and only from features. See src/vibe/fromFeatures.ts.

interface TrackMood {
  id: string;
  energy: number | null;
  valence: number | null;
  danceability: number | null;
  acousticness: number | null;
  speechiness: number | null;
}

/** Vibe per track, Postgres-cached; classifies misses deterministically from audio features. */
export async function resolveVibesWeb(tracks: TrackMood[]): Promise<Map<string, VibeVerdict>> {
  const result = await getCachedVibes(tracks.map((t) => t.id));
  for (const t of tracks) {
    if (result.has(t.id)) continue;
    const verdict = vibeFromFeatures(t);
    if (verdict) {
      await putCachedVibe(t.id, verdict);
      result.set(t.id, verdict);
    }
  }
  return result;
}
