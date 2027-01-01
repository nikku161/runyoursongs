import type { ResolvedTrack } from "../bpm/resolver.ts";

/** A fully-resolved library track: BPM + mood (ReccoBeats) + genre (iTunes) + mood tags (Last.fm). */
export interface LibraryTrack extends ResolvedTrack {
  genre: string | null;
  /** Listener-voted tags like "workout", "chill", "party" — empty array if none found or no API key configured. */
  moodTags: string[];
}
