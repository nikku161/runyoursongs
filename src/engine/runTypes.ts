export interface RunType {
  key: string;
  label: string;
  /** Target cadence range in steps per minute. Defaults — later personalised from Strava cadence data. */
  cadenceMin: number;
  cadenceMax: number;
  /**
   * Allowed "energy" (intensity, 0-1) range for this run type — keeps rave-intensity
   * tracks out of easy/long runs and keeps tempo/intervals appropriately intense,
   * independent of whether the BPM math happens to match.
   */
  energyMin: number;
  energyMax: number;
  /**
   * Minimum "danceability" (0-1, rhythmic steadiness) — a track can score high on
   * energy from dense instrumentation while still having a loose, non-run-friendly feel.
   */
  danceabilityMin: number;
  /**
   * Maximum "acousticness" (0-1, how unplugged/mellow the production is). This is the
   * strongest signal for catching a track that half/double-time-matches on BPM but is
   * actually a mellow ballad — energy alone can be fooled by a full-band arrangement
   * (e.g. Bollywood productions often read as numerically energetic despite a soft feel).
   * Intervals/tempo get the tightest cap; easy/long allow more room for chiller songs.
   */
  acousticnessMax: number;
  /**
   * Last.fm mood/occasion tags (lowercased) that reinforce this run type's intent —
   * a finer signal than genre, since a mellow ballad and a hype anthem can share the
   * same broad genre label (e.g. both "Bollywood") but very different tags.
   */
  wantedTags: string[];
  /** Tags that work against this run type's intent even if genre/audio-features passed. */
  unwantedTags: string[];
}

/** Below this "valence" (musical positivity, 0-1), a track reads as sad/somber — wrong for any run. */
export const MIN_VALENCE = 0.25;

/** Above this "speechiness", a track is more spoken-word/podcast than song (Spotify's own documented threshold). */
export const MAX_SPEECHINESS = 0.66;

const CALM_TAGS = ["chill", "mellow", "relax", "relaxing", "calm", "acoustic", "soft", "peaceful"];
const INTENSE_TAGS = [
  "workout",
  "gym",
  "running",
  "energetic",
  "upbeat",
  "party",
  "dance",
  "pump up",
  "hype",
  "power",
  "aggressive",
  "motivational",
  "fast",
  "banger",
];
// These read as "wrong mood for a run, regardless of measured energy" on any run type.
const ALWAYS_UNWANTED = ["sad", "melancholy", "romantic", "ballad", "sleep", "emotional", "sentimental", "heartbreak"];

export const DEFAULT_RUN_TYPES: RunType[] = [
  {
    key: "easy",
    label: "Easy Run",
    cadenceMin: 158,
    cadenceMax: 168,
    energyMin: 0.3,
    energyMax: 0.65,
    danceabilityMin: 0.35,
    acousticnessMax: 0.75,
    wantedTags: CALM_TAGS,
    unwantedTags: [...ALWAYS_UNWANTED, "aggressive", "hardcore", "angry", "intense"],
  },
  {
    key: "long",
    label: "Long Run",
    cadenceMin: 162,
    cadenceMax: 172,
    energyMin: 0.3,
    energyMax: 0.65,
    danceabilityMin: 0.35,
    acousticnessMax: 0.75,
    wantedTags: CALM_TAGS,
    unwantedTags: [...ALWAYS_UNWANTED, "aggressive", "hardcore", "angry", "intense"],
  },
  {
    key: "tempo",
    label: "Tempo Run",
    cadenceMin: 172,
    cadenceMax: 180,
    energyMin: 0.5,
    energyMax: 0.85,
    danceabilityMin: 0.45,
    acousticnessMax: 0.5,
    wantedTags: INTENSE_TAGS,
    unwantedTags: [...ALWAYS_UNWANTED, ...CALM_TAGS],
  },
  {
    key: "intervals",
    label: "Intervals",
    cadenceMin: 178,
    cadenceMax: 188,
    energyMin: 0.6,
    energyMax: 1.0,
    danceabilityMin: 0.5,
    acousticnessMax: 0.4,
    wantedTags: INTENSE_TAGS,
    unwantedTags: [...ALWAYS_UNWANTED, ...CALM_TAGS],
  },
];

/**
 * A song fits a cadence range if its raw BPM matches directly, or doubled — most
 * people naturally strike the ground on every beat or every other beat, so a 92 BPM
 * track legitimately suits a 184 spm cadence. Halving isn't checked: it would only
 * ever fire for a raw detected tempo above ~320 BPM, which essentially never occurs
 * in real tracks, so it was dead weight, not a source of bad matches.
 */
export function bpmMatchesCadence(bpm: number, cadenceMin: number, cadenceMax: number): boolean {
  return (bpm >= cadenceMin && bpm <= cadenceMax) || (bpm * 2 >= cadenceMin && bpm * 2 <= cadenceMax);
}

/**
 * 0-1 score for how close a song's cadence-matching candidate (raw or doubled BPM)
 * sits to the center of the target range — used to rank matches, not just admit them.
 */
export function cadenceFitScore(bpm: number, cadenceMin: number, cadenceMax: number): number | null {
  const center = (cadenceMin + cadenceMax) / 2;
  const halfWidth = (cadenceMax - cadenceMin) / 2;
  const candidates = [bpm, bpm * 2].filter((c) => c >= cadenceMin && c <= cadenceMax);
  if (candidates.length === 0) return null;
  const bestDistance = Math.min(...candidates.map((c) => Math.abs(c - center)));
  return 1 - bestDistance / halfWidth;
}

/**
 * 0-1 score from Last.fm mood tags: +1 per wanted tag present, -1 per unwanted tag,
 * net clamped to [-2,2] and mapped to [0,1]. No tags at all (no API key, or nobody's
 * tagged this track) returns a neutral 0.5 rather than being punished for missing data.
 */
export function tagFitScore(tags: string[], runType: RunType): number {
  if (tags.length === 0) return 0.5;
  let net = 0;
  for (const tag of tags) {
    if (runType.wantedTags.includes(tag)) net++;
    if (runType.unwantedTags.includes(tag)) net--;
  }
  const clamped = Math.max(-2, Math.min(2, net));
  return (clamped + 2) / 4;
}
