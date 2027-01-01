# Card art drop point

Generated card artwork goes here. Prompts: [`../../NANOBANANA-CARD-PROMPTS.md`](../../NANOBANANA-CARD-PROMPTS.md).

## Reference images (committed, not generated)

Attach these to every generation — they're the fix for the material drifting between runs.

| File | What it is | Use for |
|---|---|---|
| `_ref-character.jpg` | Hero puppet, head and shoulders — smooth matte paint, faceted forms, oversized head | Any prompt with a character |
| `_ref-cardboard.jpg` | Treadmill prop — corrugated kraft, visible fluting and cut edges | Emblems, icons, backdrops, card back |

`_ref-character.jpg` was **re-cropped 2026-09-06** from `public/treadmill/puppet-idle.png` (the full-res 2752x1536 still), for the same reason as the cardboard one: the previous crop came from the 720x1280 video poster and was soft. The new crop is 380x400, sharp enough to read the sculpted paint texture in the hair and face, and stops above the shirt logo. `_ref-cardboard.jpg`
was **re-cropped 2026-09-05** from `public/treadmill/puppet-run.png` instead (the full-res
2752×1536 still, not the 720×1280 video poster) — the original crop was a thin strip with the
shoe cut off mid-frame and visibly blurry from motion blur in the source video frame. The new
crop is sharp, shows the corrugated fluting and layered edges clearly, and has no text.
Both deliberately avoid the `Kredfit.com` lettering on the shirt and console.

## How many images do we actually need?

**Recommended: 5 generated, not 20.** The original manifest ignored the size things display at.

### Generate these (5)
| File | Displays at | Why it's worth it |
|---|---|---|
| `card-back.webp` | 320×300 | **Highest value.** First thing every signed-out visitor sees. |
| `card-stock.webp` | 320 wide | Card material. Check contrast after — `.rc-season` already fails AA at 2.51:1. |
| `story-bg.webp` | 1080×1920 | The shareable artifact. |
| `og-bg.webp` | 1200×630 | Link previews. |
| `puppet-generic.webp` | 104×104 | One fallback for runners with no Strava photo. |

### Don't generate these (yet)

**Tier emblems ×4 — do it in CSS instead.** `.rc-tier` is a ~60×20px pill, so an emblem renders
about **14px tall**. A detailed medallion is mush at that size. The actual bug (A2: Gold and Elite
render identically, because `.rc-tier` has bronze/silver overrides but none for gold/elite) is two
CSS rules, no art required. Revisit if the card is ever redesigned with a large tier badge.

**Archetype icons ×6 — hand-author as SVG instead.** They'd sit next to `.rc-arch` at ~14–16px.
At that size a crisp vector beats a photographic PNG, weighs a few hundred bytes, scales to any DPR,
and can be recoloured with `currentColor`. Generating six raster icons that must match each other is
strictly harder and worse.

**Archetype puppets: 6 → 1.** They only appear when a Strava user has **no profile photo**, the
archetype is already printed as text right under the portrait, and six near-identical figures that
must match each other is the hardest consistency problem in the set. Start with one generic puppet;
add per-archetype versions only if the fallback turns out to matter.

## Format

**Use `.webp`, not `.png`.** These are photographic and fully opaque (flat `#17130f` ground, no
alpha needed), which is the worst case for PNG. The two existing 320×320 PNGs are ~170 KB each;
the same image as WebP at ~85% quality is typically **15–25 KB**, roughly a 10× saving on bytes
every visitor downloads. 256×256 is plenty for a 104px slot even at 2× DPR.

## Naming

Tier and archetype names come from `tierFor()` and `ARCHETYPE` in `src/engine/card.ts`. If per-file
variants are ever added back, keep those exact names so paths can be derived from card data.

## basePath

Files here serve from `/runyoursongs/card/<name>`, not `/card/<name>`. Raw CSS `url()`, `<img src>`
and `fetch` all need the prefix (`src/lib/basePath.ts`); `next/image` and `<Link>` add it themselves.

## Status

**Wired and live: `card-medallion.jpg`.** It renders as a 96px circle in `.card-back`, replacing the
old `?` glyph, with the double gold frame drawn in CSS. `card-back-full.jpg` is just a 640px archive
of the source generation, not referenced by any code.

Everything else here is still unconsumed: adding files changes nothing on screen until its wiring
lands. Backgrounds are planned as CSS `background-image` over the existing gradients, so a missing
file degrades silently to today's look rather than showing a broken image.

**Still needed (4 of 5):** `card-stock` (generated 2026-09-06 and judged usable, but never saved into
this folder), `story-bg` (generated landscape, needs a re-run at 9:16 with fainter lane lines),
`og-bg`, `puppet-generic`.

**Generated so far: 2 puppets, both superseded.**
- `puppet-endurance.png` — came back as **carved wood** (chisel facets, grain), not the hero's
  painted finish. Build did read correctly as lean. Off-centre with dead space at left, cropped at
  the waist, and a **stray white sparkle** bottom-right. Background has a vignette, not flat.
- `puppet-speedster.png` — came back as **newsprint collage with legible printed text** across arms
  and torso, and the build reads broad/muscular, which is the *Engine* description rather than
  Speedster.

Root cause was the prompt, not the generations: it asked for "newspaper-mâché … visible seams, paper
layering", a material the hero doesn't actually have, so the model invented a different one each run.
Style contract and §1b are rewritten; regenerate against `_ref-character.jpg`.
