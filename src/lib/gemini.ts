/**
 * Gemini / "Nano Banana" (gemini-2.5-flash-image) image→image call that turns the athlete's
 * Strava photo into the paper-mâché puppet portrait used on the runner card. Entirely gated by
 * GEMINI_API_KEY: with no key it returns null and the card falls back to the Strava photo, so the
 * app never depends on this. The model id is env-overridable in case Google renames it.
 */
import { logError } from "./log";

const MODEL = process.env.GEMINI_IMAGE_MODEL || "gemini-2.5-flash-image";

/**
 * The per-user generation prompt — the one that has to work for *anyone* who connects Strava.
 * Canonical copy; `NANOBANANA-CARD-PROMPTS.md` §1a mirrors it for hand-running in AI Studio.
 *
 * Two things this is deliberately granular about, because both were previously wrong:
 *  - **Framing.** The result renders in `.rc-portrait` at 104x104 with object-fit:cover. The old
 *    prompt asked for a full-body "mid-stride running pose", which put the face at roughly 15px —
 *    so the personalisation, the entire point, was invisible. It is now a fixed bust portrait.
 *  - **Coverage.** Identity used to be one line. Real Strava photos are group race shots, distant
 *    full-body shots, sunglasses-and-cap shots, and quite often a dog or a landscape. Each of those
 *    needs a defined outcome, and skin tone / hair texture / headwear need explicit protection
 *    because image models tend to drift them toward a generic default.
 */
const PUPPET_RULES = [
  // --- Material and finish -------------------------------------------------
  "MATERIAL: painted clay or resin. Clean matte paint, softly faceted simplified forms, gently",
  "rounded edges, a slightly oversized head, simple friendly features, subtle hand-made",
  "irregularity. The surface is smoothly painted. It is NOT newsprint, NOT paper collage, NOT",
  "visible paper seams, NOT wood grain, NOT carving marks, NOT fabric weave, NOT glossy plastic,",
  "NOT metal, NOT a 3D render, NOT photorealistic.",

  // --- Framing: identical for every user, because it is cropped to a small square tile ---
  "FRAMING: a bust portrait. Head and shoulders only, cropped at mid-chest. Front or slight 3/4",
  "view with the face turned toward the camera. Centre the head horizontally; the head fills about",
  "the middle third of the frame. Square 1:1. Use identical framing and head size every time, so",
  "many of these can sit side by side. Do NOT produce a full-body figure, a running pose, or a",
  "small distant subject.",

  // --- Identity: the whole point of the feature ----------------------------
  "PRESERVE, ACCURATELY — the figurine must be recognisable as this specific person:",
  "skin tone and undertone exactly as photographed;",
  "hair colour, length and texture (straight, wavy, curly, coily, afro, braids, cornrows, locs,",
  "buzzed, receding, or bald);",
  "facial hair exactly as shown (none, stubble, moustache, goatee, or full beard) and its colour;",
  "eye colour, eyebrow shape and thickness;",
  "face shape, nose shape, lip fullness, jawline and cheekbones;",
  "apparent age, including grey or white hair and lines;",
  "build, as far as the neck and shoulders show it;",
  "glasses — keep the frame shape and colour; if they are sunglasses keep them on and do NOT",
  "invent eyes behind them;",
  "headwear — keep it, and keep it accurate: running cap, visor, beanie, headband, hijab, turban,",
  "patka or durag. NEVER remove religious or cultural headwear;",
  "clearly visible earrings, piercings, a distinctive mole or a scar.",

  // --- Bias guards ---------------------------------------------------------
  "DO NOT CHANGE: do not lighten, darken or neutralise skin tone. Do not change ethnicity, gender",
  "presentation, age or body size. Do not slim, beautify, de-age, straighten hair, remove a beard,",
  "remove glasses or remove headwear. Do not drift the face toward a generic or default look. If a",
  "trait is visible in the photo it must survive into the figurine.",

  // --- Real-world source photos, in priority order -------------------------
  "SOURCE PHOTO HANDLING, in this order:",
  "1. If more than one person appears, portray ONLY the single most prominent one — largest, most",
  "in focus, nearest the centre — and ignore everyone else.",
  "2. If it is a full-body or distant photo (a race photo, for example), crop in and portray only",
  "their head and shoulders at the framing above.",
  "3. If the face is partly blocked by a hand, bottle, medal or bib, portray it as it would look",
  "unobstructed, keeping every visible trait.",
  "4. If the face is turned away, deeply shadowed, or too small or blurred to read, keep whatever IS",
  "legible (hair, skin tone, headwear, build) and keep the rest simple and neutral rather than",
  "inventing detail.",
  "5. If the image is low resolution or heavily compressed, simplify. Do not hallucinate detail.",
  "6. If there is no human in the photo at all (a dog, a shoe, a landscape, a logo, a race bib),",
  "ignore its content entirely and produce a generic anonymous runner figurine in the same",
  "material, framing and lighting.",

  // --- Wardrobe, light, ground --------------------------------------------
  "WARDROBE: a plain running singlet or t-shirt in a muted tone with a single gold #f2a900 accent.",
  "Simple and unbranded. Ignore the clothing in the source photo apart from headwear.",
  "LIGHT AND GROUND: warm soft studio key light from the upper left, gentle shadow on the figure.",
  "Background a flat solid dark charcoal #17130f — completely flat, no vignette, no gradient, no",
  "floor, no cast shadow on the background, no scenery, no props.",

  // --- Hard negatives ------------------------------------------------------
  "NEVER INCLUDE: any text, letters or numbers, including race bib numbers, sponsor logos or",
  "clothing branding copied from the source photo. No watermark, no signature, no border, no frame,",
  "no decorative sparkles, stars or lens glints. No extra limbs, no second head, no duplicated",
  "figure. Output exactly one figurine.",
].join(" ");

/**
 * The prompt varies by whether a style reference is attached (AVATAR_REFERENCE_URL), because the
 * wording has to tell the model which of the two images is which. Claiming "two images are
 * attached" when only one is would be worse than saying nothing.
 */
export function puppetPrompt(hasReference: boolean): string {
  const intro = hasReference
    ? [
        "Two images are attached. The FIRST is the SOURCE PHOTO: the person to portray. The SECOND",
        "is the STYLE REFERENCE: match its material, finish and lighting exactly, and copy nothing",
        "else from it — not its face, subject, pose, colours, clothing or any text.",
        "Repaint the person from the source photo as a hand-painted stop-motion figurine of",
        "themselves.",
      ].join(" ")
    : [
        "One image is attached: the SOURCE PHOTO, the person to portray. Repaint them as a",
        "hand-painted stop-motion figurine of themselves.",
      ].join(" ");
  return `${intro} ${PUPPET_RULES}`;
}

/** Back-compat: the no-reference form. Prefer `puppetPrompt(hasReference)`. */
export const PUPPET_PROMPT = puppetPrompt(false);

interface InlinePart {
  inline_data: { mime_type: string; data: string };
}

async function fetchInline(url: string): Promise<InlinePart | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    const mime = r.headers.get("content-type") || "image/jpeg";
    return { inline_data: { mime_type: mime, data: buf.toString("base64") } };
  } catch {
    return null;
  }
}

export function geminiAvailable(): boolean {
  return !!process.env.GEMINI_API_KEY;
}

/** Generate the puppet avatar from a photo URL. Returns a data URL, or null on any failure. */
export async function generatePuppetAvatar(photoUrl: string): Promise<string | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;

  const photo = await fetchInline(photoUrl);
  if (!photo) return null;

  // Resolve the style reference BEFORE building the prompt: the wording has to match how many
  // images actually get attached, and in what order (source photo first, reference second).
  // Strongly recommended — point AVATAR_REFERENCE_URL at /runyoursongs/card/_ref-character.jpg.
  // Without it the model invents the material, which is what made earlier batches inconsistent.
  const refUrl = process.env.AVATAR_REFERENCE_URL;
  const ref = refUrl ? await fetchInline(refUrl) : null;

  const parts: (InlinePart | { text: string })[] = [{ text: puppetPrompt(!!ref) }, photo];
  if (ref) parts.push(ref);

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${key}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts }] }),
      },
    );
    if (!res.ok) {
      logError("gemini/avatar", new Error(`${res.status}: ${await res.text()}`));
      return null;
    }
    const json = (await res.json()) as {
      candidates?: { content?: { parts?: Array<Record<string, unknown>> } }[];
    };
    // REST returns camelCase (inlineData); accept snake_case too, just in case.
    for (const p of json.candidates?.[0]?.content?.parts ?? []) {
      const inline = (p.inlineData ?? p.inline_data) as
        | { data?: string; mimeType?: string; mime_type?: string }
        | undefined;
      if (inline?.data) {
        const mime = inline.mimeType || inline.mime_type || "image/png";
        return `data:${mime};base64,${inline.data}`;
      }
    }
    return null;
  } catch (e) {
    logError("gemini/avatar", e);
    return null;
  }
}
