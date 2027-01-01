import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { getSession } from "@/lib/session";
import { userExists } from "@/lib/db";
import { getValidStravaToken } from "@/lib/providerTokens";
import { runWithEngineAuth } from "@/engine/authContext";
import { fetchActivity, fetchLatestRun } from "@/strava/activities";
import { toRunShare, fmtPace, fmtDuration, fmtDate, type RunShare } from "@/lib/runShare";
import { decodePolyline, downsampleRoutes, routesToSvgPaths } from "@/lib/polyline";
import { readPlaylistCover } from "@/lib/publicPlaylist";
import { matchTrackToCadence } from "@/lib/coverMatch";
import { markRunShared } from "@/lib/runEvents";
import { logError } from "@/lib/log";

export const runtime = "nodejs";

// Instagram story / reel canvas.
const W = 1080;
const H = 1920;
const GOLD = "#f2a900";
const INK = "#f5f5f2";
const MUTED = "#a3a39f";
const GROUND = "#17130f";
const PANEL = "rgba(18,15,11,0.55)";
const ART = 760; // route-art box
const MAX_POINTS = 2600;

export type Template = "bold" | "route" | "photo" | "cover";

export interface Cover {
  name: string;
  coverUrl: string;
  /** The matched track's BPM, when the cover came from a cadence-matched track. */
  bpm?: number;
}

/**
 * The story backdrop, inlined as a data URI. Satori can't fetch a relative URL, and reading it once
 * at module load beats re-reading per request. Missing file falls back to the flat ground colour.
 */
const BACKDROP: string | null = (() => {
  try {
    const buf = readFileSync(join(process.cwd(), "public/card/story-bg.jpg"));
    return `data:image/jpeg;base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
})();

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
      <div style={{ display: "flex", fontSize: 88, fontWeight: 800, color: INK }}>{value}</div>
      <div style={{ display: "flex", fontSize: 32, letterSpacing: 4, color: MUTED, textTransform: "uppercase", marginTop: 8 }}>
        {label}
      </div>
    </div>
  );
}

function Brand() {
  return (
    <div style={{ display: "flex", alignItems: "center" }}>
      <div style={{ fontSize: 40, fontWeight: 800, letterSpacing: 8, color: GOLD, textTransform: "uppercase" }}>
        runyoursongs
      </div>
    </div>
  );
}

/** Hero distance + stat row, shared across templates. `glass` wraps it in a soft panel for depth. */
function StatBlock({ run, glass }: { run: RunShare; glass?: boolean }) {
  const stats = (
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "flex-end" }}>
        <div style={{ display: "flex", fontSize: 300, fontWeight: 800, lineHeight: 0.9, color: INK }}>
          {run.distanceKm.toFixed(2)}
        </div>
        <div style={{ display: "flex", fontSize: 96, fontWeight: 800, color: GOLD, marginBottom: 40, marginLeft: 16 }}>km</div>
      </div>
      <div style={{ display: "flex", fontSize: 44, color: INK, marginTop: 8, maxWidth: 900, overflow: "hidden" }}>{run.name}</div>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          borderTop: "2px solid rgba(245,245,242,0.14)",
          paddingTop: 48,
          marginTop: 40,
        }}
      >
        <Stat value={fmtDuration(run.durationSec)} label="time" />
        <Stat value={fmtPace(run.paceSecPerKm)} label="/km" />
        <Stat
          value={run.cadenceSpm ? String(run.cadenceSpm) : `${run.elevationMeters}m`}
          label={run.cadenceSpm ? "spm" : "climb"}
        />
      </div>
    </div>
  );
  if (!glass) return stats;
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        padding: 56,
        borderRadius: 40,
        background: PANEL,
        border: "1px solid rgba(245,245,242,0.12)",
        boxShadow: "0 40px 90px rgba(0,0,0,0.55)",
      }}
    >
      {stats}
    </div>
  );
}

/**
 * Route art rendered as an <img> of an inline-SVG data URI (a bare inline <svg> fails in Satori).
 * A faint wide under-stroke + a bright thin top-stroke fakes a glow without SVG filters, which the
 * PNG rasteriser (resvg) supports only patchily.
 */
function routeArt(polyline: string | null): string | null {
  if (!polyline) return null;
  const routes = downsampleRoutes([decodePolyline(polyline)], MAX_POINTS);
  const paths = routesToSvgPaths(routes, ART);
  if (paths.length === 0) return null;
  const under = paths
    .map((d) => `<path d="${d}" fill="none" stroke="${GOLD}" stroke-width="16" stroke-opacity="0.22" stroke-linecap="round" stroke-linejoin="round"/>`)
    .join("");
  const top = paths
    .map((d) => `<path d="${d}" fill="none" stroke="${GOLD}" stroke-width="6" stroke-opacity="1" stroke-linecap="round" stroke-linejoin="round"/>`)
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${ART}" height="${ART}" viewBox="0 0 ${ART} ${ART}">${under}${top}</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/** BOLD: the classic dark card, now with a layered gradient ground for depth. */
function cardBold(run: RunShare | null) {
  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 96,
        background: GROUND,
        ...(BACKDROP ? { backgroundImage: `url(${BACKDROP})`, backgroundSize: `${W}px ${H}px` } : {}),
        color: INK,
        fontFamily: "sans-serif",
      }}
    >
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: W,
          height: H,
          backgroundImage:
            "radial-gradient(1200px 900px at 20% 0%, rgba(242,169,0,0.16), rgba(0,0,0,0) 60%), linear-gradient(180deg, rgba(0,0,0,0.1) 0%, rgba(0,0,0,0.55) 100%)",
        }}
      />
      <div style={{ display: "flex", position: "relative" }}>
        <Brand />
      </div>
      <div style={{ display: "flex", flexDirection: "column", position: "relative" }}>
        <div style={{ fontSize: 44, color: MUTED }}>{run ? fmtDate(run.dateISO) : ""}</div>
        {run ? (
          <StatBlock run={run} />
        ) : (
          <div style={{ display: "flex", fontSize: 56, fontWeight: 800, marginTop: 16 }}>
            Connect Strava to make your run card
          </div>
        )}
      </div>
      <div style={{ display: "flex", fontSize: 56, fontWeight: 800, position: "relative" }}>
        Run to your&nbsp;<span style={{ color: GOLD }}>own</span>&nbsp;songs.
      </div>
    </div>
  );
}

/** ROUTE: the run's GPS trace as the hero, glowing gold on a dark gradient. */
function cardRoute(run: RunShare, art: string) {
  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 96,
        color: INK,
        fontFamily: "sans-serif",
        background: GROUND,
        backgroundImage:
          "radial-gradient(1100px 1100px at 50% 34%, rgba(242,169,0,0.18), rgba(0,0,0,0) 62%), linear-gradient(180deg, #1c1711 0%, #0c0a08 100%)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <Brand />
        <div style={{ display: "flex", fontSize: 40, color: MUTED }}>{fmtDate(run.dateISO)}</div>
      </div>
      <div style={{ display: "flex", justifyContent: "center", alignItems: "center" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={art} width={ART} height={ART} alt="" />
      </div>
      <StatBlock run={run} glass />
    </div>
  );
}

/** PHOTO: the athlete's own Strava photo full-bleed, with a scrim and the stats floated over it. */
function cardPhoto(run: RunShare, photoUrl: string) {
  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "flex-end",
        padding: 96,
        color: INK,
        fontFamily: "sans-serif",
        background: GROUND,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={photoUrl}
        width={W}
        height={H}
        alt=""
        style={{ position: "absolute", top: 0, left: 0, width: W, height: H, objectFit: "cover" }}
      />
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: W,
          height: H,
          backgroundImage:
            "linear-gradient(180deg, rgba(0,0,0,0.45) 0%, rgba(0,0,0,0) 32%, rgba(8,6,4,0.35) 58%, rgba(8,6,4,0.92) 100%)",
        }}
      />
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          position: "absolute",
          top: 96,
          left: 96,
          width: W - 192,
        }}
      >
        <Brand />
        <div style={{ display: "flex", fontSize: 40, color: INK }}>{fmtDate(run.dateISO)}</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", position: "relative" }}>
        <StatBlock run={run} />
      </div>
    </div>
  );
}

/** An equalizer strip: deterministic bar heights seeded off the run, the music-identity motif. */
function EqBars({ seed, count = 26, maxH = 90, faint }: { seed: number; count?: number; maxH?: number; faint?: boolean }) {
  const bars = Array.from({ length: count }, (_, i) => {
    const t = (Math.sin(seed * 0.7 + i * 0.9) + 1) / 2; // 0..1, smooth + deterministic
    const h = Math.round(16 + t * (maxH - 16));
    return { h, key: i };
  });
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: maxH }}>
      {bars.map((b) => (
        <div
          key={b.key}
          style={{
            display: "flex",
            width: 14,
            height: b.h,
            borderRadius: 6,
            background: GOLD,
            opacity: faint ? 0.22 : 0.9,
          }}
        />
      ))}
    </div>
  );
}

/** COVER: the run framed as music — the playlist's art full-bleed, a BPM pill + EQ motif, glass stats. */
function cardCover(run: RunShare, cover: Cover | null) {
  const bpm = cover?.bpm ?? run.cadenceSpm ?? null;
  const seed = Math.round(run.distanceKm * 100) + (run.cadenceSpm ?? 0);
  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 96,
        color: INK,
        fontFamily: "sans-serif",
        background: GROUND,
        ...(cover
          ? {}
          : {
              backgroundImage:
                "radial-gradient(1100px 1100px at 50% 24%, rgba(242,169,0,0.22), rgba(0,0,0,0) 60%), linear-gradient(180deg, #221a10 0%, #0b0907 100%)",
            }),
      }}
    >
      {cover ? (
        <img
          src={cover.coverUrl}
          width={W}
          height={W}
          alt=""
          style={{ position: "absolute", top: 0, left: 0, width: W, height: W, objectFit: "cover" }}
        />
      ) : null}
      {/* Scrim so the art reads as a backdrop and the text stays legible */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: W,
          height: H,
          backgroundImage:
            "linear-gradient(180deg, rgba(8,6,4,0.62) 0%, rgba(8,6,4,0.28) 28%, rgba(8,6,4,0.70) 60%, rgba(8,6,4,0.96) 100%)",
        }}
      />
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", position: "relative" }}>
        <Brand />
        <div style={{ display: "flex", fontSize: 40, color: INK }}>{fmtDate(run.dateISO)}</div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", position: "relative" }}>
        {/* Music-identity band: playlist name, a BPM pill, and an equalizer strip */}
        <div style={{ display: "flex", alignItems: "center", marginBottom: 24 }}>
          <div style={{ display: "flex", fontSize: 40, fontWeight: 700, color: INK, maxWidth: 680, overflow: "hidden" }}>
            {cover ? `♪ ${cover.name}` : "♪ cadence-matched"}
          </div>
          {bpm ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                marginLeft: 24,
                padding: "10px 26px",
                borderRadius: 999,
                background: GOLD,
              }}
            >
              <div style={{ display: "flex", fontSize: 40, fontWeight: 800, color: "#17130f" }}>{bpm} BPM</div>
            </div>
          ) : null}
        </div>
        <div style={{ display: "flex", marginBottom: 44 }}>
          <EqBars seed={seed} maxH={110} />
        </div>
        <StatBlock run={run} glass />
      </div>
    </div>
  );
}

function render(run: RunShare | null, template: Template, cover: Cover | null) {
  if (!run) return cardBold(null);
  if (template === "cover") return cardCover(run, cover);
  if (template === "photo" && run.photoUrl) return cardPhoto(run, run.photoUrl);
  if (template === "route") {
    const art = routeArt(run.polyline);
    if (art) return cardRoute(run, art);
  }
  return cardBold(run);
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const templateParam = url.searchParams.get("template");
  const template: Template =
    templateParam === "route" || templateParam === "photo" || templateParam === "cover"
      ? templateParam
      : "bold";
  const playlistParam = url.searchParams.get("playlist");

  const opts = { width: W, height: H, headers: { "Cache-Control": "private, no-store" } };

  const session = await getSession();
  if (!session.userId || !(await userExists(session.userId))) {
    return new ImageResponse(cardBold(null), opts);
  }

  let stravaToken: string;
  try {
    stravaToken = await getValidStravaToken(session.userId);
  } catch {
    return new ImageResponse(cardBold(null), opts);
  }

  const idParam = url.searchParams.get("id");
  const id = idParam ? Number(idParam) : null;

  try {
    const run = await runWithEngineAuth({ stravaToken }, () =>
      id ? fetchActivity(id) : fetchLatestRun(),
    );
    const share = run ? toRunShare(run) : null;
    if (run) void markRunShared(session.userId, run.id);
    let cover: Cover | null = null;
    if (template === "cover" && playlistParam) {
      // Prefer the track whose BPM matches this run's cadence; fall back to the playlist's own cover.
      const matched = share ? await matchTrackToCadence(playlistParam, share.cadenceSpm) : null;
      cover = matched
        ? { name: `${matched.name} · ${matched.artist}`, coverUrl: matched.coverUrl, bpm: matched.bpm }
        : await readPlaylistCover(playlistParam);
    }
    return new ImageResponse(render(share, template, cover), opts);
  } catch (e) {
    logError("api/share/run/image", e);
    return new ImageResponse(cardBold(null), opts);
  }
}
