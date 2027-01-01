"use client";

import { useCallback, useEffect, useState } from "react";
import { BASE_PATH } from "@/lib/basePath";
import { ArchetypeIcon, TierEmblem } from "./CardGlyphs";

interface Attribute {
  key: string;
  label: string;
  score: number;
  est?: boolean;
}
interface Card {
  overall: number;
  tier: "Bronze" | "Silver" | "Gold" | "Elite";
  archetype: string;
  attributes: Attribute[];
  micro: {
    totalDistanceKm: number;
    longestKm: number;
    streakWeeks: number;
    bestPaceSecPerKm: number | null;
    weeklyTss: number;
    aerobicEf: number | null;
    aerobicEfTrendPct: number | null;
  };
  spark: number[];
}
interface Athlete {
  displayName: string;
  photoUrl: string | null;
  firstName: string;
}
interface CardResponse {
  athlete: Athlete;
  card: Card;
  weeks: number;
}

function fmtPace(sec: number | null): string | null {
  if (!sec || sec <= 0) return null;
  return `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
}

export function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  const n = values.length;
  const gap = 2;
  const bw = (100 - gap * (n - 1)) / n;
  return (
    <svg
      className="rc-spark"
      viewBox="0 0 100 22"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {values.map((v, i) => {
        const hgt = Math.max(1.2, (v / max) * 20);
        return (
          <rect
            key={i}
            x={i * (bw + gap)}
            y={22 - hgt}
            width={bw}
            height={hgt}
            rx="0.6"
          />
        );
      })}
    </svg>
  );
}

/** Placeholder shown while /api/card loads, sized close to the real card so it reserves space
 *  instead of popping in (no layout shift for the common "has runs" case). */
function RunnerCardSkeleton() {
  return (
    <div className="run-card" aria-hidden="true">
      <div className="rc-top">
        <span className="skel sk-tier" />
        <span className="skel sk-ovr" />
      </div>
      <div className="skel sk-portrait" />
      <div className="skel sk-name" />
      <div className="skel sk-arch" />
      <div className="rc-attrs">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div className="rc-attr" key={i}>
            <span className="skel sk-cell" />
            <span className="skel sk-bar" />
            <span className="skel sk-cell" />
          </div>
        ))}
      </div>
      <div className="skel sk-trend" />
      <div className="skel sk-foot" />
    </div>
  );
}

/** Shown when /api/card fails outright (network or 5xx) — distinct from "no runs yet". */
function RunnerCardError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="card-note">
      <p className="card-note-title">Couldn’t load your card</p>
      <p className="card-note-body">
        Something went wrong reading your Strava.
      </p>
      <button type="button" className="card-note-retry" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

/** Shown when Strava is connected but there are no runs yet to build a card from. */
function RunnerCardEmpty() {
  return (
    <div className="card-note">
      <p className="card-note-title">No runs yet</p>
      <p className="card-note-body">
        Save a run on Strava and your runner card builds itself from your last
        12 weeks.
      </p>
    </div>
  );
}

/**
 * The runner's game-style card, shown once Strava is connected: their name + photo, an OVR
 * rating, an archetype, and five attribute bars (the standout one glows) — all from /api/card
 * (last 12 weeks). The card "levels up" as their Strava improves. Renders nothing until the
 * data loads or if there are no runs, so it never shows an empty shell.
 */
// The four attributes we show on the card. Engine and Grit (both estimates) are computed by the
// engine and still feed the RATING, but they stay off the card to keep it readable and jargon-free.
const SHOWN_KEYS = ["endurance", "speed", "consistency", "climb"] as const;
// Archetype label per visible attribute, so the archetype always names a bar you can see.
const VISIBLE_ARCHETYPE: Record<string, string> = {
  endurance: "Endurance",
  speed: "Speedster",
  consistency: "Grinder",
  climb: "Climber",
};

export default function RunnerCard() {
  const [data, setData] = useState<CardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(false);
    setLoading(true);
    fetch(`${BASE_PATH}/api/card`)
      .then((r) => {
        if (!r.ok) throw new Error("card request failed");
        return r.json();
      })
      .then((d: CardResponse | null) => {
        // A 200 with no runs (totalDistanceKm 0) is the empty state, not an error.
        if (d?.card && d.card.micro.totalDistanceKm > 0) {
          setData(d);
        }
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Share the card as an image: on phones this opens the native share sheet (Instagram, WhatsApp,
  // etc.); on desktop, where the Web Share API can't take files, it downloads the PNG to upload.
  const share = useCallback(async () => {
    setSharing(true);
    setShareMsg(null);
    try {
      const res = await fetch(`${BASE_PATH}/api/card/image`);
      if (!res.ok) throw new Error("image request failed");
      const blob = await res.blob();
      const file = new File([blob], "runyoursongs-card.png", { type: "image/png" });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.share && nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], title: "My RunYourSongs card" });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "runyoursongs-card.png";
        a.click();
        URL.revokeObjectURL(url);
        setShareMsg("Saved — upload it to your story.");
      }
    } catch (e) {
      // A user dismissing the share sheet throws AbortError; that isn't a failure, so stay quiet.
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        setShareMsg("Couldn’t make the image — try again.");
      }
    } finally {
      setSharing(false);
    }
  }, []);

  if (loading) return <RunnerCardSkeleton />;
  if (error) return <RunnerCardError onRetry={load} />;
  if (!data) return <RunnerCardEmpty />;
  const { athlete, card, weeks } = data;
  const shownAttrs = card.attributes.filter((a) =>
    (SHOWN_KEYS as readonly string[]).includes(a.key),
  );
  const topScore = Math.max(...shownAttrs.map((a) => a.score));
  const topAttr = [...shownAttrs].sort((a, b) => b.score - a.score)[0];
  const spread = topAttr ? topAttr.score - Math.min(...shownAttrs.map((a) => a.score)) : 0;
  const archetype = spread <= 10 ? "All-Rounder" : VISIBLE_ARCHETYPE[topAttr.key];
  const bestPace = fmtPace(card.micro.bestPaceSecPerKm);
  const portrait = athlete.photoUrl;

  return (
    <>
    <div className={`run-card tier-${card.tier.toLowerCase()}`}>
      <div className="rc-foil" aria-hidden="true" />

      <div className="rc-top">
        <span className="rc-tier">
          <TierEmblem tier={card.tier} />
          {card.tier}
        </span>
        <span className="rc-ovr">
          <b>{card.overall}</b>
          <small>RATING</small>
        </span>
      </div>

      <div className="rc-portrait">
        {portrait ? (
          // eslint-disable-next-line @next/next/no-img-element -- external/data-URL avatar, not a Next asset
          <img src={portrait} alt="" referrerPolicy="no-referrer" />
        ) : (
          <span>{(athlete.firstName || "R").charAt(0).toUpperCase()}</span>
        )}
      </div>
      <div className="rc-name">{athlete.displayName}</div>
      <div className="rc-arch">
        <ArchetypeIcon archetype={archetype} />
        {archetype}
      </div>

      <div className="rc-attrs">
        {shownAttrs.map((a) => (
          <div
            key={a.key}
            className={`rc-attr${a.score === topScore ? " hi" : ""}`}
          >
            <span className="n">{a.label}</span>
            <span className="bar">
              <i style={{ width: `${a.score}%` }} />
            </span>
            <span className="val">{a.score}</span>
          </div>
        ))}
      </div>

      <div className="rc-trend">
        <span className="rc-trend-label">Weekly km</span>
        <Spark values={card.spark} />
      </div>

      <div className="rc-foot">
        <span className="stats">
          <b>{card.micro.totalDistanceKm} km</b> · <b>{card.micro.longestKm}</b>{" "}
          longest
          {bestPace ? (
            <>
              {" "}
              · <b>{bestPace}</b>/km
            </>
          ) : null}
        </span>
        <span className="brand">runyoursongs</span>
      </div>
      <div className="rc-season">{weeks}-week form</div>
    </div>

    <div className="rc-share-row">
      <button type="button" className="rc-share" onClick={share} disabled={sharing}>
        {sharing ? "Preparing…" : "Share card"}
      </button>
      {shareMsg ? <span className="rc-share-msg">{shareMsg}</span> : null}
    </div>
    </>
  );
}
