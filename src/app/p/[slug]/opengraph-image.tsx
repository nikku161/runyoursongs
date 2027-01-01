import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { getPlaylistBySlug } from "@/lib/playlists";

/**
 * The generated backdrop, inlined as a data URI. Satori can't fetch a relative URL, and reading it
 * once at module load beats re-reading per request. If the file is missing the OG card falls back
 * to the flat ground colour, so this can never break link previews.
 */
const BACKDROP: string | null = (() => {
  try {
    const buf = readFileSync(join(process.cwd(), "public/card/og-bg.jpg"));
    return `data:image/jpeg;base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
})();

export const runtime = "nodejs";
export const alt = "Run playlist — runyoursongs";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Dynamic share-link preview: run type + cadence fit + track count over the brand ground. */
export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let title = "Your run, scored.";
  // Not the brand: the eyebrow above already says runyoursongs, so repeating it here just
  // printed the name twice on the fallback card.
  let sub = "Cadence-matched running playlists";
  try {
    const p = await getPlaylistBySlug(slug);
    if (p?.isPublic) {
      title = p.snapshot.name;
      sub = `${p.snapshot.runType} · ${p.snapshot.cadenceFitPct}% cadence · ${p.snapshot.tracks.length} tracks`;
    }
  } catch {
    /* default card */
  }

  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: 80,
          background: "#17130f",
          ...(BACKDROP
            ? { backgroundImage: `url(${BACKDROP})`, backgroundSize: "1200px 630px" }
            : {}),
          color: "#f5f5f2",
        }}
      >
        <div style={{ fontSize: 30, letterSpacing: 6, color: "#f2a900", textTransform: "uppercase" }}>
          runyoursongs
        </div>
        <div style={{ fontSize: 88, fontWeight: 800, lineHeight: 1.05, marginTop: 24 }}>{title}</div>
        <div style={{ fontSize: 36, color: "#a3a39f", marginTop: 28 }}>{sub}</div>
      </div>
    ),
    size,
  );
}
