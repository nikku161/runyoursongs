import type { Vibe, VibeVerdict } from "./types.ts";

/**
 * Deterministic vibe + run-worthiness from audio features alone.
 *
 * Why this exists: Spotify's Developer Terms forbid feeding Spotify content (track names,
 * artist names, etc.) to an ML/AI model. The old classifier sent name + artist to an LLM,
 * which is exactly that. These features come from ReccoBeats (a third party, see
 * src/bpm/reccobeats.ts), NOT from Spotify, so classifying from them sends nothing to any model.
 *
 * Tradeoff (documented in src/vibe/types.ts and docs/spotify-compliance.md): audio features
 * cannot read lyrics or cultural context, so "devotional" is not detectable here and
 * "romantic"/"sad" are only weak proxies. Known tracks keep their existing cached verdict;
 * this only runs for cache misses. Returns null when there aren't enough features to judge,
 * and the caller then scores the track neutrally (same as the old no-key fallback).
 */
export interface MoodFeatures {
  energy: number | null;
  valence: number | null;
  danceability: number | null;
  acousticness: number | null;
  speechiness: number | null;
}

export function vibeFromFeatures(f: MoodFeatures): VibeVerdict | null {
  const { energy, valence, danceability } = f;
  if (energy === null || valence === null || danceability === null) return null;
  const acousticness = f.acousticness ?? 0;
  const speechiness = f.speechiness ?? 0;

  // Vibe label, ordered most-specific first.
  let vibe: Vibe;
  if (acousticness >= 0.6 || energy < 0.35) {
    // Unplugged / low-energy: somber if the mood is down, otherwise mellow.
    vibe = valence < 0.35 ? "sad" : "chill";
  } else if (energy >= 0.75 && danceability >= 0.55) {
    vibe = "hype";
  } else if (valence >= 0.6 && energy >= 0.5) {
    vibe = "feel-good";
  } else if (valence < 0.4 && energy < 0.6) {
    // Low-positivity, mid-energy: most often a ballad or duet. Weak proxy for "romantic".
    vibe = "romantic";
  } else {
    vibe = "steady-groove";
  }

  // Run-worthiness 0-10: energy and danceability drive it; acoustic/spoken/somber drag it down.
  let score = (energy * 0.6 + danceability * 0.4) * 10;
  score -= acousticness * 4; // unplugged/acoustic is poor for running
  score -= speechiness * 5; // spoken-word/podcast-like is not a run song
  if (valence < 0.3) score -= 1.5; // somber
  const runWorthiness = Math.max(0, Math.min(10, Math.round(score)));

  return { vibe, runWorthiness };
}
