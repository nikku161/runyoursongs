import { ImageResponse } from "next/og";
import { getSession } from "@/lib/session";
import { userExists } from "@/lib/db";
import { getValidStravaToken } from "@/lib/providerTokens";
import { runWithEngineAuth } from "@/engine/authContext";
import { fetchRecentRuns } from "@/strava/activities";
import { fetchAthlete } from "@/strava/athlete";
import { buildRunnerCard, type RunnerCard } from "@/engine/card";
import { readCardCache } from "@/lib/cardCache";
import { logError } from "@/lib/log";

export const runtime = "nodejs";

// Instagram portrait (4:5) — the shape a feed post keeps without cropping.
const W = 1080;
const H = 1350;
const WEEKS = 12;
const INK = "#f5f5f2";
const MUTED = "#a3a39f";
const TRACK = "rgba(255,255,255,0.09)";

// The four attributes shown on the card (Engine and Grit feed the RATING but stay off the card).
const SHOWN_KEYS = ["endurance", "speed", "consistency", "climb"];
const VISIBLE_ARCHETYPE: Record<string, string> = {
  endurance: "Endurance",
  speed: "Speedster",
  consistency: "Grinder",
  climb: "Climber",
};

// Tier metal: the frame and fill colour for each tier, with an ink colour for text on the badge.
const TIER: Record<string, { metal: string; ink: string }> = {
  Bronze: { metal: "#cd7f45", ink: "#2a1a0e" },
  Silver: { metal: "#c9cdd2", ink: "#20242a" },
  Gold: { metal: "#f2a900", ink: "#1a1205" },
  Elite: { metal: "#ffd977", ink: "#1a1205" },
};

interface Athlete {
  displayName: string;
  photoUrl: string | null;
  firstName: string;
}
interface CardBody {
  athlete: Athlete;
  card: RunnerCard;
  weeks: number;
}

function fmtPace(sec: number | null): string | null {
  if (!sec || sec <= 0) return null;
  return `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
}

/** Fetch the portrait and inline it as a data URI; Satori can't be trusted to fetch a remote URL at
 *  render time, and a slow avatar host shouldn't hang the image. Null on any failure → initial shown. */
async function toDataUrl(src: string | null): Promise<string | null> {
  if (!src) return null;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 2500);
    const res = await fetch(src, { signal: ctrl.signal });
    clearTimeout(t);
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "image/jpeg";
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${type};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

function render(body: CardBody, portrait: string | null) {
  const { athlete, card, weeks } = body;
  const tier = TIER[card.tier] ?? TIER.Bronze;
  const shown = card.attributes.filter((a) => SHOWN_KEYS.includes(a.key));
  const top = [...shown].sort((a, b) => b.score - a.score)[0];
  const topScore = top ? top.score : 0;
  const spread = top ? top.score - Math.min(...shown.map((a) => a.score)) : 0;
  const archetype = spread <= 10 ? "All-Rounder" : VISIBLE_ARCHETYPE[top.key];
  const pace = fmtPace(card.micro.bestPaceSecPerKm);
  const sparkMax = Math.max(1, ...card.spark);
  const footParts = [
    `${card.micro.totalDistanceKm} km`,
    `${card.micro.longestKm} longest`,
    ...(pace ? [`${pace}/km`] : []),
  ];

  return (
    <div
      style={{
        width: W,
        height: H,
        display: "flex",
        flexDirection: "column",
        padding: 56,
        background: "linear-gradient(180deg, #1b1712 0%, #0f0c08 100%)",
        border: `12px solid ${tier.metal}`,
        position: "relative",
        fontFamily: "sans-serif",
      }}
    >
      {/* Holographic sweep */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: W,
          height: H,
          display: "flex",
          background:
            "linear-gradient(115deg, transparent 32%, rgba(255,255,255,0.10) 48%, transparent 64%)",
        }}
      />
      {/* Inner frame line */}
      <div
        style={{
          position: "absolute",
          top: 20,
          left: 20,
          width: W - 40,
          height: H - 40,
          display: "flex",
          border: "2px solid rgba(255,255,255,0.12)",
          borderRadius: 24,
        }}
      />

      {/* Top row: tier badge + RATING plate */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div
          style={{
            display: "flex",
            fontSize: 34,
            fontWeight: 800,
            letterSpacing: 6,
            textTransform: "uppercase",
            color: tier.ink,
            background: tier.metal,
            borderRadius: 999,
            padding: "14px 30px",
          }}
        >
          {card.tier}
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: "14px 28px 18px",
            borderRadius: 24,
            background: "rgba(0,0,0,0.3)",
            border: "1px solid rgba(255,255,255,0.14)",
          }}
        >
          <div style={{ display: "flex", fontSize: 118, fontWeight: 800, lineHeight: 0.9, color: INK }}>
            {card.overall}
          </div>
          <div style={{ display: "flex", fontSize: 28, fontWeight: 800, letterSpacing: 8, color: MUTED, marginTop: 6 }}>
            RATING
          </div>
        </div>
      </div>

      {/* Portrait */}
      <div style={{ display: "flex", justifyContent: "center", marginTop: 16 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 240,
            height: 240,
            borderRadius: 24,
            overflow: "hidden",
            border: `4px solid ${tier.metal}`,
            background: "rgba(23,19,15,0.9)",
            color: tier.metal,
            fontSize: 120,
            fontWeight: 800,
          }}
        >
          {portrait ? (
            // eslint-disable-next-line @next/next/no-img-element -- Satori image, inlined data URI
            <img src={portrait} width={240} height={240} style={{ objectFit: "cover" }} alt="" />
          ) : (
            (athlete.firstName || "R").charAt(0).toUpperCase()
          )}
        </div>
      </div>

      {/* Nameplate + archetype */}
      <div style={{ display: "flex", justifyContent: "center", marginTop: 18 }}>
        <div
          style={{
            display: "flex",
            fontSize: 64,
            fontWeight: 800,
            color: INK,
            padding: "6px 36px",
            borderRadius: 16,
            background: "linear-gradient(180deg, rgba(255,255,255,0.08), rgba(0,0,0,0.3))",
          }}
        >
          {athlete.displayName}
        </div>
      </div>
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          fontSize: 32,
          fontWeight: 800,
          letterSpacing: 8,
          textTransform: "uppercase",
          color: tier.metal,
          marginTop: 12,
        }}
      >
        {archetype}
      </div>

      {/* Attribute bars */}
      <div style={{ display: "flex", flexDirection: "column", marginTop: 34 }}>
        {shown.map((a) => (
          <div key={a.key} style={{ display: "flex", alignItems: "center", marginBottom: 18 }}>
            <div
              style={{
                display: "flex",
                width: 300,
                fontSize: 30,
                fontWeight: 800,
                letterSpacing: 3,
                textTransform: "uppercase",
                color: a.score === topScore ? tier.metal : MUTED,
              }}
            >
              {a.label}
            </div>
            <div style={{ display: "flex", flex: 1, height: 24, borderRadius: 12, background: TRACK }}>
              <div
                style={{
                  display: "flex",
                  width: `${a.score}%`,
                  height: "100%",
                  borderRadius: 12,
                  background: a.score === topScore ? tier.metal : "rgba(255,255,255,0.55)",
                }}
              />
            </div>
            <div
              style={{
                display: "flex",
                width: 90,
                justifyContent: "flex-end",
                fontSize: 44,
                fontWeight: 800,
                color: INK,
              }}
            >
              {a.score}
            </div>
          </div>
        ))}
      </div>

      {/* Weekly-km sparkline */}
      <div style={{ display: "flex", flexDirection: "column", marginTop: 12 }}>
        <div style={{ display: "flex", fontSize: 26, fontWeight: 800, letterSpacing: 6, textTransform: "uppercase", color: MUTED, marginBottom: 10 }}>
          Weekly km
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", height: 78 }}>
          {card.spark.map((v, i) => (
            <div
              key={i}
              style={{
                display: "flex",
                flex: 1,
                marginRight: i === card.spark.length - 1 ? 0 : 8,
                height: Math.max(6, (v / sparkMax) * 78),
                borderRadius: 5,
                background: tier.metal,
                opacity: 0.85,
              }}
            />
          ))}
        </div>
      </div>

      {/* Footer */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginTop: "auto",
          paddingTop: 30,
          borderTop: "2px solid rgba(245,245,242,0.14)",
        }}
      >
        <div style={{ display: "flex", fontSize: 30, fontWeight: 700, color: INK }}>
          {footParts.join("  ·  ")}
        </div>
        <div style={{ display: "flex", fontSize: 28, fontWeight: 800, letterSpacing: 5, textTransform: "uppercase", color: tier.metal }}>
          runyoursongs
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "center", fontSize: 22, letterSpacing: 8, textTransform: "uppercase", color: "rgba(245,245,242,0.3)", marginTop: 16 }}>
        {weeks}-week form
      </div>
    </div>
  );
}

/**
 * The runner card as a 1080×1350 PNG for sharing. Reuses the warm /api/card cache when present
 * (the client fetches /api/card first), else re-derives from Strava, same as /api/card.
 */
export async function GET() {
  const opts = { width: W, height: H, headers: { "Cache-Control": "private, no-store" } };

  const session = await getSession();
  if (!session.userId || !(await userExists(session.userId))) {
    return new Response("unauthorized", { status: 401 });
  }
  const userId = session.userId;

  try {
    let body = readCardCache(userId) as CardBody | null;
    if (!body) {
      const stravaToken = await getValidStravaToken(userId);
      body = await runWithEngineAuth({ stravaToken }, async () => {
        const [runs, athlete] = await Promise.all([fetchRecentRuns(WEEKS), fetchAthlete()]);
        return { athlete, card: buildRunnerCard(runs, WEEKS), weeks: WEEKS };
      });
    }
    if (!body || body.card.micro.totalDistanceKm <= 0) {
      return new Response("no_card", { status: 404 });
    }
    const portrait = await toDataUrl(body.athlete.photoUrl);
    return new ImageResponse(render(body, portrait), opts);
  } catch (e) {
    logError("api/card/image", e);
    return new Response("card_image_failed", { status: 502 });
  }
}
