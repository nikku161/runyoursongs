import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { userExists } from "@/lib/db";
import { getValidSpotifyToken, getValidStravaToken } from "@/lib/providerTokens";
import { runWithEngineAuth } from "@/engine/authContext";
import { exportLibrary } from "@/spotify/library";
import { fetchRecentRuns } from "@/strava/activities";
import { buildProfile, personaliseRunTypes } from "@/engine/profile";
import { fetchFavourites } from "@/spotify/favourites";
import { deriveTasteBounds } from "@/engine/curation";
import { selectTracksForRun, type ScoringContext } from "@/engine/matcher";
import { orderAsJourney } from "@/engine/arc";
import { DEFAULT_RUN_TYPES, bpmMatchesCadence, type RunType } from "@/engine/runTypes";
import { createOrUpdatePlaylist } from "@/spotify/playlist";
import type { LibraryTrack } from "@/engine/libraryTrack";
import { resolveBpmWeb, resolveGenresWeb, resolveVibesWeb } from "@/lib/resolve";
import { loadFeedbackScores } from "@/lib/caches";
import { upsertPlaylist } from "@/lib/playlists";
import { checkGenerateAllowed, recordGenerate } from "@/lib/usage";
import { logError } from "@/lib/log";

export const runtime = "nodejs";
// First-run library sync + resolution can take a while; allow headroom (Vercel caps this).
export const maxDuration = 60;

const DEFAULT_MINUTES: Record<string, number> = { easy: 35, long: 75, tempo: 30, intervals: 25 };

/**
 * POST { runType: "easy"|"long"|"tempo"|"intervals", minutes?: number }
 * The full pipeline as a service: library sync → BPM/vibe/genre resolve (Postgres cache)
 * → personalise from Strava → score → arc → create/update the Spotify playlist → persist.
 */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session.userId || !(await userExists(session.userId))) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }
  const userId = session.userId;

  const body = (await req.json().catch(() => ({}))) as { runType?: string; minutes?: number };
  const validKeys = DEFAULT_RUN_TYPES.map((rt) => rt.key);
  const runTypeKey = body.runType;
  if (!runTypeKey || !validKeys.includes(runTypeKey)) {
    return NextResponse.json({ error: "invalid_run_type", validKeys }, { status: 400 });
  }
  const minutes =
    typeof body.minutes === "number" && body.minutes > 0 ? body.minutes : DEFAULT_MINUTES[runTypeKey];

  // Guardrail: per-user rate limit (≤20/day, ≥10s apart). Wrapped so a DB/schema error
  // (e.g. the usage_daily table missing because migrations weren't re-run) surfaces a
  // legible 502 detail instead of a bare 500.
  let rl: Awaited<ReturnType<typeof checkGenerateAllowed>>;
  try {
    rl = await checkGenerateAllowed(userId);
  } catch (e) {
    logError("api/generate", e, { userId, at: "checkGenerateAllowed" });
    return NextResponse.json(
      { error: "generate_failed", detail: e instanceof Error ? e.message : String(e) },
      { status: 502 },
    );
  }
  if (!rl.ok) {
    const message =
      rl.reason === "daily"
        ? "Daily generate limit reached — try again tomorrow."
        : `Easy — give it ${rl.retryAfterSec ?? 10}s between playlists.`;
    return NextResponse.json(
      { error: "rate_limited", reason: rl.reason, message },
      { status: 429, headers: rl.retryAfterSec ? { "Retry-After": String(rl.retryAfterSec) } : undefined },
    );
  }

  let spotifyToken: string;
  try {
    spotifyToken = await getValidSpotifyToken(userId);
  } catch {
    return NextResponse.json({ error: "spotify_not_connected" }, { status: 400 });
  }
  // Strava is optional — without it we fall back to generic cadence targets.
  let stravaToken: string | undefined;
  try {
    stravaToken = await getValidStravaToken(userId);
  } catch {
    stravaToken = undefined;
  }

  try {
    const result = await runWithEngineAuth({ spotifyToken, stravaToken }, async () => {
      const library = await exportLibrary();

      let runTypes: RunType[] = DEFAULT_RUN_TYPES;
      if (stravaToken) {
        try {
          const runs = await fetchRecentRuns(12);
          if (runs.length > 0) runTypes = personaliseRunTypes(buildProfile(runs, 12));
        } catch {
          /* keep generic defaults */
        }
      }

      let favouriteAffinity = new Map<string, number>();
      try {
        favouriteAffinity = (await fetchFavourites()).affinity;
      } catch {
        /* no favourites signal */
      }

      const resolved = await resolveBpmWeb(library);

      // Only run-eligible tracks get a vibe. resolveVibesWeb classifies from audio features
      // (ReccoBeats), so the ResolvedTrack rows are passed through with their mood fields intact.
      const eligibleForVibe = resolved.filter(
        (t) =>
          t.bpm !== null &&
          runTypes.some((rt) => bpmMatchesCadence(t.bpm!, rt.cadenceMin, rt.cadenceMax)),
      );
      const vibes = await resolveVibesWeb(eligibleForVibe);

      const usable = resolved
        .filter((t) => t.bpm !== null)
        .map((t) => ({ id: t.id, name: t.name, artist: t.artist }));
      const genreMap = await resolveGenresWeb(usable);

      const withGenre: LibraryTrack[] = resolved.map((t) => ({
        ...t,
        genre: genreMap.get(t.id) ?? null,
        moodTags: [],
      }));

      const tasteBounds = deriveTasteBounds(withGenre);
      const feedbackScores = await loadFeedbackScores(userId);
      const runType = runTypes.find((rt) => rt.key === runTypeKey)!;
      const ctx: ScoringContext = { favouriteAffinity, vibes, tasteBounds, feedbackScores };

      const selected = selectTracksForRun(withGenre, runType, minutes, ctx);
      if (selected.length === 0) return { empty: true as const };

      const favouriteIds = new Set(
        selected.filter((s) => s.favouriteScore > 0).map((s) => s.track.id),
      );
      const ordered = orderAsJourney(selected, runType, favouriteIds, vibes);

      const totalMin = Math.round(ordered.reduce((sum, s) => sum + s.track.durationMs, 0) / 60000);
      const avgCadenceFit = ordered.reduce((sum, s) => sum + s.cadenceScore, 0) / ordered.length;
      const favCount = ordered.filter((s) => s.favouriteScore > 0).length;
      const dominantGenre = ordered.find((s) => s.track.genre)?.track.genre ?? null;

      const name = `${runType.label} (Auto)`;
      const description = [
        `Built for your ${runType.label.toLowerCase()}: ${runType.cadenceMin}-${runType.cadenceMax} spm (${Math.round(avgCadenceFit * 100)}% cadence fit).`,
        favCount > 0 ? `${favCount} of your most-played songs.` : "",
        dominantGenre ? `Mostly ${dominantGenre}.` : "",
        `${ordered.length} tracks, ~${totalMin} min.`,
      ]
        .filter(Boolean)
        .join(" ");

      const { playlist, wasUpdate } = await createOrUpdatePlaylist(
        name,
        description,
        ordered.map((s) => s.track.id),
      );
      const { shareSlug } = await upsertPlaylist(userId, runType.key, playlist.id, {
        name,
        playlistUrl: playlist.url,
        runType: runType.label,
        cadenceMin: runType.cadenceMin,
        cadenceMax: runType.cadenceMax,
        cadenceFitPct: Math.round(avgCadenceFit * 100),
        minutes: totalMin,
        dominantGenre,
        tracks: ordered.map((s) => ({
          name: s.track.name,
          artist: s.track.artist,
          bpm: s.track.bpm !== null ? Math.round(s.track.bpm) : null,
          vibe: vibes.get(s.track.id)?.vibe ?? null,
          favourite: s.favouriteScore > 0,
        })),
      });

      return {
        empty: false as const,
        playlistUrl: playlist.url,
        wasUpdate,
        shareSlug,
        runType: runType.label,
        minutes: totalMin,
        trackCount: ordered.length,
        tracks: ordered.map((s) => ({
          id: s.track.id,
          name: s.track.name,
          artist: s.track.artist,
          bpm: s.track.bpm !== null ? Math.round(s.track.bpm) : null,
          genre: s.track.genre,
          vibe: vibes.get(s.track.id)?.vibe ?? null,
          favourite: s.favouriteScore > 0,
        })),
      };
    });

    if (result.empty) {
      return NextResponse.json({ error: "no_matching_tracks" }, { status: 422 });
    }
    await recordGenerate(userId); // only successful generations count against the limit
    return NextResponse.json(result);
  } catch (e) {
    logError("api/generate", e, { userId });
    const detail = e instanceof Error ? e.message : String(e);
    // Spotify Development-Mode allow-list: a valid token, but this account isn't on the
    // app's User Management list, so every Web API call 403s. Not a bug — surface it plainly.
    if (/\b403\b/.test(detail) && /not registered|Developer Dashboard/i.test(detail)) {
      return NextResponse.json({ error: "spotify_not_allowlisted", detail }, { status: 403 });
    }
    return NextResponse.json({ error: "generate_failed", detail }, { status: 502 });
  }
}
