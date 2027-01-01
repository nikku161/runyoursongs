import type { Track } from "../spotify/library.ts";
import { getCached, putCached } from "./cache.ts";
import { reccoBeatsFeatures, type AudioFeatures } from "./reccobeats.ts";
import { getSongBpm, getSongBpmEnabled } from "./getsongbpm.ts";

export interface ResolvedTrack extends Track {
  bpm: number | null;
  bpmSource: string | null;
  /** 0-1 mood/production fields (coherence + filtering) — null when unavailable. */
  energy: number | null;
  valence: number | null;
  danceability: number | null;
  acousticness: number | null;
  speechiness: number | null;
}

export interface ResolveStats {
  total: number;
  fromCache: number;
  fromRecco: number;
  fromGetSongBpm: number;
  unresolved: number;
}

const EMPTY_MOOD = {
  energy: null,
  valence: null,
  danceability: null,
  acousticness: null,
  speechiness: null,
} as const;

/** Layered resolution: local cache → ReccoBeats (batch) → GetSongBPM (per-track, optional). */
export async function resolveBpm(
  tracks: Track[],
): Promise<{ resolved: ResolvedTrack[]; stats: ResolveStats }> {
  const stats: ResolveStats = {
    total: tracks.length,
    fromCache: 0,
    fromRecco: 0,
    fromGetSongBpm: 0,
    unresolved: 0,
  };
  const out = new Map<string, ResolvedTrack>();
  const misses: Track[] = [];

  for (const t of tracks) {
    const cached = getCached(t.id);
    // A cached entry from before a mood field existed is treated as a miss, so it
    // gets backfilled on the next resolve rather than requiring a manual cache wipe.
    const needsBackfill =
      cached?.bpm !== null &&
      cached?.source === "reccobeats" &&
      (cached?.energy === null || cached?.danceability === null);
    if (cached && !needsBackfill) {
      if (cached.bpm !== null) stats.fromCache++;
      out.set(t.id, {
        ...t,
        bpm: cached.bpm,
        bpmSource: cached.source,
        energy: cached.energy,
        valence: cached.valence,
        danceability: cached.danceability,
        acousticness: cached.acousticness,
        speechiness: cached.speechiness,
      });
    } else {
      misses.push(t);
    }
  }

  if (misses.length > 0) {
    console.log(`Resolving ${misses.length} tracks via ReccoBeats...`);
    const recco = await reccoBeatsFeatures(misses.map((t) => t.id));
    const stillMissing: Track[] = [];
    for (const t of misses) {
      const f: AudioFeatures | undefined = recco.get(t.id);
      if (f !== undefined) {
        putCached(t.id, f.bpm, "reccobeats", f.energy, f.valence, f.danceability, f.acousticness, f.speechiness);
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
        stats.fromRecco++;
      } else {
        stillMissing.push(t);
      }
    }

    if (stillMissing.length > 0 && getSongBpmEnabled()) {
      console.log(`Trying GetSongBPM for ${stillMissing.length} remaining tracks...`);
      for (const t of stillMissing) {
        const bpm = await getSongBpm(t.name, t.artist.split(",")[0]);
        // GetSongBPM doesn't provide mood/production data.
        putCached(t.id, bpm, bpm !== null ? "getsongbpm" : null);
        out.set(t.id, { ...t, bpm, bpmSource: bpm !== null ? "getsongbpm" : null, ...EMPTY_MOOD });
        if (bpm !== null) stats.fromGetSongBpm++;
        await new Promise((r) => setTimeout(r, 350));
      }
    } else {
      for (const t of stillMissing) {
        putCached(t.id, null, null);
        out.set(t.id, { ...t, bpm: null, bpmSource: null, ...EMPTY_MOOD });
      }
    }
  }

  const resolved = [...out.values()];
  stats.unresolved = resolved.filter((t) => t.bpm === null).length;
  return { resolved, stats };
}
