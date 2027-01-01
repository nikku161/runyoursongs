import type { LibraryTrack } from "./libraryTrack.ts";
import type { RunType } from "./runTypes.ts";
import { bpmMatchesCadence, cadenceFitScore, tagFitScore, MIN_VALENCE, MAX_SPEECHINESS } from "./runTypes.ts";
import { isSelfCurated, type TasteBounds } from "./curation.ts";
import type { VibeVerdict } from "../vibe/types.ts";
import { HARD_SESSION_BANNED_VIBES, ALWAYS_BANNED_VIBES } from "../vibe/types.ts";

export interface ScoringContext {
  /** spotifyId -> 0-1 affinity from the runner's actual top tracks. */
  favouriteAffinity: Map<string, number>;
  /** spotifyId -> semantic verdict. Missing = unknown, scored neutrally. */
  vibes: Map<string, VibeVerdict>;
  /** Feature bounds learned from the runner's own run playlists. */
  tasteBounds: TasteBounds;
  /** spotifyId -> -1..+1 behavioural signal from past runs (skips vs completes). */
  feedbackScores?: Map<string, number>;
}

export interface ScoredTrack {
  track: LibraryTrack;
  score: number;
  cadenceScore: number;
  vibeScore: number;
  favouriteScore: number;
  curatedScore: number;
  genreScore: number;
  tagScore: number;
  moodScore: number;
  /** How much past-run behaviour nudged this track's score (+ = kept, - = skipped). */
  feedbackAdjustment: number;
}

type WithMood<T> = T & {
  energy: number;
  valence: number;
  danceability: number;
  acousticness: number;
  speechiness: number;
};

function hasFullMoodData<T extends LibraryTrack>(t: T): t is WithMood<T> {
  return (
    t.energy !== null &&
    t.valence !== null &&
    t.danceability !== null &&
    t.acousticness !== null &&
    t.speechiness !== null
  );
}

function moodVector(t: WithMood<LibraryTrack>): number[] {
  return [t.energy, t.valence, t.danceability, t.acousticness, t.speechiness];
}

function centroid(vectors: number[][]): number[] {
  const dims = vectors[0].length;
  const sums = new Array(dims).fill(0);
  for (const v of vectors) for (let i = 0; i < dims; i++) sums[i] += v[i];
  return sums.map((s) => s / vectors.length);
}

function euclideanDistance(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
  return Math.sqrt(sum);
}

const MAX_MOOD_DISTANCE = Math.sqrt(5); // 5 dims, each in [0,1]

/** Sessions above the anaerobic threshold, where research shows music no longer lowers
 * perceived exertion — its job there is psych-up, so mellow tracks are simply wrong. */
function isHardSession(runType: RunType): boolean {
  return runType.key === "tempo" || runType.key === "intervals";
}

/**
 * Semantic vibe carries the most weight of any single factor because it is the only
 * signal that captures what a song *means*. Everything else describes its surface —
 * and surface measurements demonstrably rank a romantic duet above a real anthem.
 */
const WEIGHTS = {
  vibe: 0.28,
  cadence: 0.2,
  favourite: 0.18,
  curated: 0.12,
  genre: 0.1,
  tags: 0.07,
  mood: 0.05,
};

// Max amount past-run behaviour can add to or subtract from a track's score. The base
// score sits in ~[0,1]; 0.15 lets a consistently-skipped track fall behind its peers
// without being able to override a strong vibe/favourite match on its own.
const FEEDBACK_SWING = 0.15;

function vibeScoreFor(verdict: VibeVerdict | undefined, runType: RunType): number {
  if (!verdict) return 0.5; // unknown: neutral, never penalised for missing data
  const worthiness = verdict.runWorthiness / 10;
  if (isHardSession(runType)) {
    if (verdict.vibe === "hype") return Math.max(worthiness, 0.85);
    if (verdict.vibe === "steady-groove") return Math.max(worthiness, 0.7);
    return worthiness * 0.5;
  }
  // Easy/long: steady-groove is the ideal cruising vibe; pure hype is tolerable but
  // not the target — you don't want to be sprinting your recovery run.
  if (verdict.vibe === "steady-groove") return Math.max(worthiness, 0.85);
  if (verdict.vibe === "feel-good") return Math.max(worthiness, 0.75);
  if (verdict.vibe === "hype") return worthiness * 0.85;
  return worthiness * 0.6;
}

export function scoreLibraryForRun(
  library: LibraryTrack[],
  runType: RunType,
  ctx: ScoringContext,
): ScoredTrack[] {
  const { tasteBounds } = ctx;
  // Taste-derived caps override hand-tuned constants when the runner has enough of
  // their own run tracks to learn from — their real habits beat our guesses.
  const acousticnessMax =
    tasteBounds.acousticnessMax !== null && isHardSession(runType)
      ? Math.min(runType.acousticnessMax, tasteBounds.acousticnessMax)
      : runType.acousticnessMax;

  const eligible = library.filter((t): t is LibraryTrack & { bpm: number } => {
    if (t.bpm === null || !bpmMatchesCadence(t.bpm, runType.cadenceMin, runType.cadenceMax)) return false;

    // Semantic vetoes come first and override every numeric signal — a heartbreak
    // ballad in an interval session is wrong however well it measures.
    const verdict = ctx.vibes.get(t.id);
    if (verdict) {
      if (ALWAYS_BANNED_VIBES.includes(verdict.vibe)) return false;
      if (isHardSession(runType) && HARD_SESSION_BANNED_VIBES.includes(verdict.vibe)) return false;
      if (isHardSession(runType) && verdict.runWorthiness < 5) return false;
      if (verdict.runWorthiness < 3) return false;
    }

    if (t.energy !== null && (t.energy < runType.energyMin || t.energy > runType.energyMax)) return false;
    if (t.valence !== null && t.valence < MIN_VALENCE) return false;
    if (t.danceability !== null && t.danceability < runType.danceabilityMin) return false;
    if (t.acousticness !== null && t.acousticness > acousticnessMax) return false;
    if (t.speechiness !== null && t.speechiness > MAX_SPEECHINESS) return false;
    return true;
  });

  const withMood = eligible.filter(hasFullMoodData);
  const moodCenter = withMood.length > 0 ? centroid(withMood.map(moodVector)) : null;

  const genreDurationMs = new Map<string, number>();
  for (const t of eligible) {
    if (t.genre) genreDurationMs.set(t.genre, (genreDurationMs.get(t.genre) ?? 0) + t.durationMs);
  }
  let dominantGenre: string | null = null;
  let maxDuration = 0;
  for (const [genre, ms] of genreDurationMs) {
    if (ms > maxDuration) {
      maxDuration = ms;
      dominantGenre = genre;
    }
  }

  const scored: ScoredTrack[] = eligible.map((t) => {
    const cadenceScore = cadenceFitScore(t.bpm, runType.cadenceMin, runType.cadenceMax) ?? 0.5;
    const vibeScore = vibeScoreFor(ctx.vibes.get(t.id), runType);
    const favouriteScore = ctx.favouriteAffinity.get(t.id) ?? 0;
    const curatedScore = isSelfCurated(t) ? 1 : 0.3;

    let moodScore = 0.5;
    if (moodCenter && hasFullMoodData(t)) {
      moodScore = 1 - euclideanDistance(moodVector(t), moodCenter) / MAX_MOOD_DISTANCE;
    }

    let genreScore = 0.5; // unknown genre: neutral, neither rewarded nor punished
    if (dominantGenre && t.genre) genreScore = t.genre === dominantGenre ? 1 : 0.15;

    const tagScore = tagFitScore(t.moodTags, runType);

    const baseScore =
      WEIGHTS.vibe * vibeScore +
      WEIGHTS.cadence * cadenceScore +
      WEIGHTS.favourite * favouriteScore +
      WEIGHTS.curated * curatedScore +
      WEIGHTS.genre * genreScore +
      WEIGHTS.tags * tagScore +
      WEIGHTS.mood * moodScore;

    // Behavioural feedback rides on top as a direct nudge rather than a weighted term:
    // a track the runner reliably skips loses up to FEEDBACK_SWING off its score, one
    // they always keep gains as much — earned from real runs, so it's allowed to move
    // the needle noticeably without drowning the first-run signals.
    const feedbackAdjustment = (ctx.feedbackScores?.get(t.id) ?? 0) * FEEDBACK_SWING;
    const score = baseScore + feedbackAdjustment;

    return {
      track: t,
      score,
      cadenceScore,
      vibeScore,
      favouriteScore,
      curatedScore,
      genreScore,
      tagScore,
      moodScore,
      feedbackAdjustment,
    };
  });

  return scored.sort((a, b) => b.score - a.score);
}

/**
 * Picks tracks for a run, guaranteeing a few of the runner's genuine favourites make it
 * in even when pure scoring would edge them out. Personal association is the strongest
 * motivational lever in the research, and a playlist of technically-correct songs the
 * runner doesn't love is the exact failure this layer exists to fix.
 */
export function selectTracksForRun(
  library: LibraryTrack[],
  runType: RunType,
  targetMinutes: number,
  ctx: ScoringContext,
  guaranteedFavourites = 3,
): ScoredTrack[] {
  const scored = scoreLibraryForRun(library, runType, ctx);
  if (scored.length === 0) return [];

  const targetMs = targetMinutes * 60_000;
  const chosen: ScoredTrack[] = [];
  // The same song often exists under several Spotify ids (album vs single vs a copy
  // sitting in another playlist), so dedupe on title+artist, not just id — hearing
  // "Unstoppable" twice in one run is exactly the kind of thing that breaks immersion.
  const usedSongKeys = new Set<string>();
  const songKey = (s: ScoredTrack) =>
    `${s.track.name.toLowerCase().trim()}|${s.track.artist.split(",")[0].toLowerCase().trim()}`;
  let totalMs = 0;

  const take = (s: ScoredTrack): boolean => {
    const key = songKey(s);
    if (usedSongKeys.has(key)) return false;
    usedSongKeys.add(key);
    chosen.push(s);
    totalMs += s.track.durationMs;
    return true;
  };

  const favourites = scored
    .filter((s) => (ctx.favouriteAffinity.get(s.track.id) ?? 0) > 0)
    .sort(
      (a, b) =>
        (ctx.favouriteAffinity.get(b.track.id) ?? 0) - (ctx.favouriteAffinity.get(a.track.id) ?? 0),
    );

  let favouritesTaken = 0;
  for (const fav of favourites) {
    if (favouritesTaken >= guaranteedFavourites || totalMs >= targetMs) break;
    if (take(fav)) favouritesTaken++;
  }

  const jittered = scored
    .map((s) => ({ s, j: s.score * (0.92 + Math.random() * 0.16) }))
    .sort((a, b) => b.j - a.j);

  for (const { s } of jittered) {
    if (totalMs >= targetMs) break;
    take(s);
  }

  return chosen;
}
