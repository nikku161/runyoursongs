/**
 * Semantic vibe — what a song *is*, not what it measures.
 *
 * This exists because audio features provably cannot separate the cases that matter:
 * "Chedkhaniyaan" (a classical-romance duet) sits closer to this runner's own
 * hand-picked run songs, by energy/valence/danceability/acousticness, than genuinely
 * great picks do. The wrongness is cultural and lyrical, not acoustic. A model that
 * knows what these songs *are* can make that call; a spectrum analyser cannot.
 */
export const VIBES = [
  "hype", // aggressive/pump-up: gym anthems, drill, hard EDM, item numbers
  "steady-groove", // driving, propulsive, but not aggressive — ideal cruising music
  "feel-good", // upbeat, sunny, celebratory
  "romantic", // love songs, duets, wedding songs
  "sad", // heartbreak, melancholy, longing
  "devotional", // bhajans, spiritual, religious
  "chill", // acoustic, lo-fi, ambient, unplugged
] as const;

export type Vibe = (typeof VIBES)[number];

export interface VibeVerdict {
  vibe: Vibe;
  /** 0-10: how well this song actually suits running, judged holistically. */
  runWorthiness: number;
}

/** Vibes that are wrong for a hard session regardless of what the numbers say. */
export const HARD_SESSION_BANNED_VIBES: Vibe[] = ["romantic", "sad", "devotional", "chill"];

/** Vibes that are wrong for any run at any intensity. */
export const ALWAYS_BANNED_VIBES: Vibe[] = ["sad"];
