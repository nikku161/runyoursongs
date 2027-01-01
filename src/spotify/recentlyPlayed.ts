import { spotifyGet } from "./client.ts";

/**
 * The runner's recently-played history — the raw material for learning from behaviour.
 * Spotify returns the last 50 plays, each with the moment it started and the track's
 * length. That's enough to tell a song that was listened through from one that got
 * skipped: if the *next* play started sooner than this track's own duration, the runner
 * cut it short.
 *
 * Note: Spotify only logs a play once it passes ~30s, so a very early skip may simply
 * be absent from this list rather than showing a short gap. Absence during a run window
 * is itself the signal — we treat "was in the playlist, never appeared" as a skip too.
 */

export interface PlayEvent {
  trackId: string;
  name: string;
  playedAt: number; // epoch ms the play started
  durationMs: number;
}

interface ApiRecentItem {
  played_at: string;
  track: { id: string | null; name: string; duration_ms: number };
}

export async function fetchRecentlyPlayed(): Promise<PlayEvent[]> {
  const res = await spotifyGet<{ items: ApiRecentItem[] }>("/me/player/recently-played?limit=50");
  return res.items
    .filter((i) => i.track.id)
    .map((i) => ({
      trackId: i.track.id!,
      name: i.track.name,
      playedAt: new Date(i.played_at).getTime(),
      durationMs: i.track.duration_ms,
    }))
    .sort((a, b) => a.playedAt - b.playedAt); // oldest first, so gaps read forward
}

export interface PlayOutcome {
  trackId: string;
  /** true if the runner cut it short (next play started before this one could finish). */
  skipped: boolean;
}

/**
 * Classifies each play within a time window as skipped or listened-through by looking
 * at the gap to the following play. A generous 15s grace absorbs crossfade and the
 * ~30s logging threshold, so only genuine skips are flagged.
 */
export function classifyPlays(events: PlayEvent[], windowStart: number, windowEnd: number): PlayOutcome[] {
  const inWindow = events.filter((e) => e.playedAt >= windowStart && e.playedAt <= windowEnd);
  const outcomes: PlayOutcome[] = [];
  const GRACE_MS = 15_000;

  for (let i = 0; i < inWindow.length; i++) {
    const current = inWindow[i];
    const next = inWindow[i + 1];
    // Without a following play we can't prove a skip, so assume it was listened to.
    const listenedMs = next ? next.playedAt - current.playedAt : current.durationMs;
    const skipped = listenedMs < current.durationMs - GRACE_MS;
    outcomes.push({ trackId: current.trackId, skipped });
  }
  return outcomes;
}
