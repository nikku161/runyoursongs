/**
 * Vector glyphs for the runner card: one emblem per tier, one icon per archetype.
 *
 * Two constraints shaped every shape in here.
 *
 * 1. They render small. The tier chip and the archetype line are both 0.6rem type, so the glyphs
 *    are set at a fixed 14-15px instead of in `em` — larger than the text beside them, because an
 *    emblem at 9.6px is a smudge. Everything is built from two or three shapes with no detail
 *    finer than about 1.5px at that size. There are no laurels or filigree: at 14px the only cue
 *    that survives is the outline, so the set is designed to be told apart by *silhouette*
 *    (disc, diamond, star, rayed star / loop, chevrons, bars, peak, heart, pentagon) rather than
 *    by ornament.
 *
 * 2. They must not depend on a font. The marks these replace were Unicode (● ◆ ★ ⬡), which means
 *    their weight, size and vertical alignment came from whichever fallback font the visitor's
 *    platform happened to pick for that codepoint, and ⬡ in particular is thin on the ground in
 *    the common Windows stack. Inline SVG renders identically everywhere.
 *
 * All glyphs are `fill="currentColor"`, so they take the tier chip's ink colour and the
 * archetype line's accent colour for free. All are decorative: the tier name and the archetype
 * name are always spelled out next to them, so they carry `aria-hidden` and add nothing for a
 * screen reader to read twice.
 */

import type { ReactElement, SVGProps } from "react";

type Tier = "Bronze" | "Silver" | "Gold" | "Elite";

const TIER_PATHS: Record<Tier, ReactElement> = {
  // One filled disc. The plainest silhouette in the set, for the entry tier.
  Bronze: <circle cx="12" cy="12" r="7" />,
  // A diamond: same visual weight as the disc, unmistakably not round.
  Silver: <path d="M12 3.5 20.5 12 12 20.5 3.5 12Z" />,
  // A five-point star. Reads as "star" down to about 10px because the points are stubby.
  Gold: (
    <path d="M12 2.6l2.7 6.1 6.6.6-5 4.4 1.5 6.5L12 16.8l-5.8 3.4 1.5-6.5-5-4.4 6.6-.6z" />
  ),
  // The Gold star plus four rays, so the top tier is the only glyph that breaks its own bounding
  // box. Slightly smaller star so the rays have somewhere to go.
  Elite: (
    <>
      <path d="M12 4.4l2.2 5 5.4.5-4.1 3.6 1.2 5.3L12 16l-4.7 2.8 1.2-5.3-4.1-3.6 5.4-.5z" />
      <path d="M12 0.4h1.1v2.6H12zM12 21h1.1v2.6H12zM0.4 11.4H3v1.1H0.4zM21 11.4h2.6v1.1H21z" />
    </>
  ),
};

/** The emblem inside the tier chip. Decorative: the tier name sits right next to it. */
export function TierEmblem({
  tier,
  ...rest
}: { tier: Tier } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      className="rc-tier-emblem"
      viewBox="0 0 24 24"
      width={14}
      height={14}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {TIER_PATHS[tier]}
    </svg>
  );
}

/**
 * Archetype icons. The engine derives six archetypes (five standout attributes plus All-Rounder
 * when the spread is tight), and each shape is picked to say what the archetype means:
 * a closed loop for distance held, chevrons for speed, even bars for turning up every week,
 * a peak for climbing, a heart for the aerobic engine, and a pentagon for all five in balance.
 */
const ARCHETYPE_PATHS: Record<string, ReactElement> = {
  // A running loop, wide and flat: distance held over time.
  Endurance: (
    <path
      d="M12 6c5 0 9 2.7 9 6s-4 6-9 6-9-2.7-9-6 4-6 9-6Zm0 2.4c-3.6 0-6.6 1.6-6.6 3.6S8.4 15.6 12 15.6 18.6 14 18.6 12 15.6 8.4 12 8.4Z"
      fillRule="evenodd"
    />
  ),
  // Two chevrons leaning forward.
  Speedster: (
    <path d="M4 4.5 12.5 12 4 19.5l-1.6-2.1L8.3 12 2.4 6.6zm8.5 0L21 12l-8.5 7.5-1.6-2.1L16.8 12l-5.9-5.4z" />
  ),
  // Three even bars: the same work, repeated, week after week.
  Grinder: <path d="M3 6.6h18v3H3zM3 13.4h18v3H3zM3 20.2h18v2H3z" />,
  // A peak with a shoulder.
  Climber: <path d="M2 20 9.4 6.2l4 6.4 2.1-2.9L22 20Z" />,
  // A heart: the aerobic engine.
  Engine: (
    <path d="M12 20.5 4.6 13a4.7 4.7 0 0 1 6.6-6.7l.8.7.8-.7A4.7 4.7 0 0 1 19.4 13z" />
  ),
  // A pentagon, one side per attribute: all five in balance.
  "All-Rounder": <path d="M12 2.8 21.5 9.7 17.9 21H6.1L2.5 9.7Z" />,
};

/**
 * The icon on the archetype line. Returns null for an archetype with no shape rather than a
 * placeholder box, so if the engine ever grows a seventh the line degrades to plain text.
 */
export function ArchetypeIcon({
  archetype,
  ...rest
}: { archetype: string } & SVGProps<SVGSVGElement>) {
  const path = ARCHETYPE_PATHS[archetype];
  if (!path) return null;
  return (
    <svg
      className="rc-arch-icon"
      viewBox="0 0 24 24"
      width={15}
      height={15}
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {path}
    </svg>
  );
}
