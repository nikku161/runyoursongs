import type { LibraryTrack } from "./libraryTrack.ts";

/**
 * The runner already told us what they run to — they built playlists for it. Those
 * hand-picked tracks are ground truth: pre-approved for exactly this context, and a
 * far better source of feature bounds than constants tuned by guesswork.
 */

const RUN_PLAYLIST_PATTERNS = [
  /\brun\b/i,
  /\brunning\b/i,
  /\bgym\b/i,
  /\bworkout\b/i,
  /\bcardio\b/i,
  /\d+\s*k(m)?\b/i, // "10KM", "5k"
  /\bmarathon\b/i,
  /\btraining\b/i,
  /\bhiit\b/i,
];

export function isRunPlaylistName(name: string): boolean {
  return RUN_PLAYLIST_PATTERNS.some((re) => re.test(name));
}

/** Tracks the runner personally placed in a run/gym playlist. */
export function selfCuratedRunTracks(library: LibraryTrack[]): LibraryTrack[] {
  return library.filter((t) => t.sources.some(isRunPlaylistName));
}

export function isSelfCurated(track: LibraryTrack): boolean {
  return track.sources.some(isRunPlaylistName);
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[index];
}

export interface TasteBounds {
  /** Derived from the runner's own run playlists; null when they have too few to trust. */
  acousticnessMax: number | null;
  energyMin: number | null;
  danceabilityMin: number | null;
  sampleSize: number;
}

/**
 * Learns feature bounds from the runner's own run playlists rather than imposing
 * generic ones. For this user the difference is stark: their hand-picked run tracks
 * have median acousticness ~0.05, while the generic intervals cap allowed 0.40 —
 * which is exactly how mellow tracks kept slipping into hard sessions.
 * Needs a real sample (>= 8 tracks) before overriding anything.
 */
export function deriveTasteBounds(library: LibraryTrack[]): TasteBounds {
  const curated = selfCuratedRunTracks(library);
  const acoustic = curated.map((t) => t.acousticness).filter((v): v is number => v !== null);
  const energy = curated.map((t) => t.energy).filter((v): v is number => v !== null);
  const dance = curated.map((t) => t.danceability).filter((v): v is number => v !== null);

  if (curated.length < 8) {
    return { acousticnessMax: null, energyMin: null, danceabilityMin: null, sampleSize: curated.length };
  }

  return {
    // 75th percentile: permissive enough to keep their occasional mellow pick,
    // strict enough to exclude what they never actually run to.
    acousticnessMax: acoustic.length >= 8 ? percentile(acoustic, 75) : null,
    // 15th percentile: don't demand more energy than their own softer picks have.
    energyMin: energy.length >= 8 ? percentile(energy, 15) : null,
    danceabilityMin: dance.length >= 8 ? percentile(dance, 15) : null,
    sampleSize: curated.length,
  };
}
