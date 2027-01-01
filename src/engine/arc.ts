import type { ScoredTrack } from "./matcher.ts";
import type { RunType } from "./runTypes.ts";
import type { Vibe, VibeVerdict } from "../vibe/types.ts";

/**
 * A run has a shape, and so should its playlist. This replaces a plain energy-ascending
 * sort with a narrative built around where runs actually get hard.
 *
 * For steady runs the classic dead zone is roughly 60-70% of the way in — past the
 * novelty, not yet in sight of the finish. That's where a runner's own favourite song
 * does the most work, so one is deliberately placed there rather than left to chance.
 *
 * For hard sessions the research changes the goal: above the anaerobic threshold music
 * stops reducing perceived exertion, so the aim is psych-up rather than pacing —
 * favourites and the hardest-hitting tracks go early and stay high.
 *
 * Within either shape, songs of the same vibe are clubbed into contiguous blocks so the
 * playlist doesn't whiplash between feel-good and hard every other track — the blocks
 * are still ordered along the energy arc, so the overall progression is preserved.
 */

type VibeMap = Map<string, VibeVerdict>;

function energyOf(s: ScoredTrack): number {
  return s.track.energy ?? 0.5;
}

function vibeOf(s: ScoredTrack, vibes: VibeMap): Vibe | "unknown" {
  return vibes.get(s.track.id)?.vibe ?? "unknown";
}

/**
 * Groups tracks into contiguous same-vibe blocks, keeping the blocks in the energy order
 * they arrived in (the caller sorts by energy first). Within a block, energy still rises,
 * so a run of "feel-good" songs flows low-to-high before the next vibe begins.
 */
function clubByVibe(tracks: ScoredTrack[], vibes: VibeMap): ScoredTrack[] {
  const blocks = new Map<string, ScoredTrack[]>();
  const blockOrder: string[] = [];
  for (const t of tracks) {
    const key = vibeOf(t, vibes);
    if (!blocks.has(key)) {
      blocks.set(key, []);
      blockOrder.push(key);
    }
    blocks.get(key)!.push(t);
  }
  // Order blocks by their mean energy so the vibe-clusters themselves climb the arc.
  blockOrder.sort((a, b) => {
    const mean = (k: string) => blocks.get(k)!.reduce((s, t) => s + energyOf(t), 0) / blocks.get(k)!.length;
    return mean(a) - mean(b);
  });
  return blockOrder.flatMap((k) => blocks.get(k)!.sort((a, b) => energyOf(a) - energyOf(b)));
}

/** Reduces jarring tempo jumps between neighbours, but never across a vibe boundary —
 * clustering songs by feel matters more than shaving a few BPM off a transition. */
function smoothBpmTransitions(tracks: ScoredTrack[], vibes: VibeMap): ScoredTrack[] {
  const result = [...tracks];
  for (let i = 1; i < result.length - 1; i++) {
    if (vibeOf(result[i], vibes) !== vibeOf(result[i + 1], vibes)) continue; // don't split a vibe block
    const prev = result[i - 1].track.bpm ?? 0;
    const current = result[i].track.bpm ?? 0;
    const next = result[i + 1].track.bpm ?? 0;
    const currentCost = Math.abs(current - prev) + Math.abs(next - current);
    const swappedCost = Math.abs(next - prev) + Math.abs(current - next);
    if (swappedCost < currentCost * 0.7) {
      [result[i], result[i + 1]] = [result[i + 1], result[i]];
    }
  }
  return result;
}

function buildSteadyArc(tracks: ScoredTrack[], favouriteIds: Set<string>, vibes: VibeMap): ScoredTrack[] {
  if (tracks.length <= 2) return [...tracks];

  const byEnergy = [...tracks].sort((a, b) => energyOf(a) - energyOf(b));

  // Opener: moderate rather than lowest — settling in, not dozing off.
  const opener = byEnergy[Math.floor(byEnergy.length * 0.3)];
  // Closer: the biggest track, saved for the finish.
  const closer = byEnergy[byEnergy.length - 1];
  // Mid-run lift: a favourite if one is available, else the next-biggest track.
  const remaining = tracks.filter((t) => t !== opener && t !== closer);
  const lift =
    remaining.find((t) => favouriteIds.has(t.track.id)) ??
    remaining.sort((a, b) => energyOf(b) - energyOf(a))[0];

  // Body clustered by vibe (blocks still climb in energy), with the lift inserted near
  // the motivational dead zone.
  const body = clubByVibe(
    remaining.filter((t) => t !== lift),
    vibes,
  );

  const liftIndex = Math.max(0, Math.round(body.length * 0.65));
  const ordered = [opener, ...body.slice(0, liftIndex), lift, ...body.slice(liftIndex), closer].filter(
    (t): t is ScoredTrack => Boolean(t),
  );

  return smoothBpmTransitions(ordered, vibes);
}

function buildHardSessionArc(tracks: ScoredTrack[], favouriteIds: Set<string>, vibes: VibeMap): ScoredTrack[] {
  if (tracks.length <= 2) return [...tracks];

  // One track to get moving, then straight into the hardest material — a warm-up ramp
  // wastes the window where music actually helps a hard session.
  const byEnergy = [...tracks].sort((a, b) => energyOf(a) - energyOf(b));
  const opener = byEnergy[Math.floor(byEnergy.length * 0.4)];

  const rest = tracks.filter((t) => t !== opener);
  // Favourites front-loaded so they land on the early reps, when psych-up matters most;
  // everything after is clustered by vibe (highest-energy blocks first for a hard session).
  const favourites = rest.filter((t) => favouriteIds.has(t.track.id)).sort((a, b) => energyOf(b) - energyOf(a));
  const others = clubByVibe(
    rest.filter((t) => !favouriteIds.has(t.track.id)),
    vibes,
  ).reverse(); // highest-energy vibe blocks first

  return smoothBpmTransitions([opener, ...favourites, ...others], vibes);
}

export function orderAsJourney(
  tracks: ScoredTrack[],
  runType: RunType,
  favouriteIds: Set<string>,
  vibes: VibeMap,
): ScoredTrack[] {
  const hard = runType.key === "tempo" || runType.key === "intervals";
  return hard
    ? buildHardSessionArc(tracks, favouriteIds, vibes)
    : buildSteadyArc(tracks, favouriteIds, vibes);
}
