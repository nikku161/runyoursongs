import { type VibeVerdict } from "./types.ts";
import { getCachedVibe, putCachedVibe } from "./vibeCache.ts";
import { vibeFromFeatures, type MoodFeatures } from "./fromFeatures.ts";

/**
 * Resolves a semantic vibe + run-worthiness for each track.
 *
 * Cache first, then a DETERMINISTIC classification from ReccoBeats audio features. Nothing is
 * sent to an LLM: Spotify's Developer Terms forbid feeding Spotify content (track/artist names)
 * to an ML/AI model, and the previous version did exactly that. Known tracks keep their cached
 * verdict (including older LLM-derived ones in the shipped seed cache); only cache misses are
 * classified, and only from features. A track with too few features is left unscored and the
 * matcher treats it neutrally. See src/vibe/fromFeatures.ts and docs/spotify-compliance.md.
 */
export type TrackToClassify = { id: string } & MoodFeatures;

export function resolveVibes(tracks: TrackToClassify[]): Map<string, VibeVerdict> {
  const result = new Map<string, VibeVerdict>();
  for (const t of tracks) {
    const cached = getCachedVibe(t.id);
    if (cached) {
      result.set(t.id, cached);
      continue;
    }
    const verdict = vibeFromFeatures(t);
    if (verdict) {
      putCachedVibe(t.id, verdict);
      result.set(t.id, verdict);
    }
  }
  return result;
}
