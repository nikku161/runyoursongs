"use client";

import { useEffect, useState, type ReactNode } from "react";
import { BASE_PATH } from "@/lib/basePath";
import { ArchetypeIcon, TierEmblem } from "./CardGlyphs";
import { Spark } from "./RunnerCard";

/**
 * The runner card, face-down until Strava is connected.
 *
 * Not connected → the card sits back-side-up: a teaser that says what's on the other side and
 * carries the Connect Strava CTA. Straight after the OAuth callback (`?connected=strava`) it
 * physically turns around to reveal the real card — the payoff for connecting. A returning
 * visitor who is already connected gets the front immediately, so the flip stays a reveal and
 * doesn't become a tic on every page load.
 *
 * The front slot is only populated when connected, so RunnerCard never fetches /api/card
 * for a signed-out visitor (that would 401 and render its error state behind the teaser).
 */
/**
 * A worked example of the card, shown to signed-out visitors. Deliberately a *template*, not a
 * plausible stranger: the name and archetype read as placeholders and the portrait is the brand
 * medallion rather than a face, so it can't be mistaken for another runner's score to measure
 * yourself against. The numbers are realistic only so the layout reads truthfully.
 */
function ExampleCard() {
  const bars: [string, number][] = [
    ["Endurance", 74],
    ["Speed", 81],
    ["Consistency", 66],
    ["Climb", 43],
  ];
  const top = Math.max(...bars.map(([, v]) => v));
  return (
    <div className="run-card tier-gold" aria-label="Example runner card">
      <div className="rc-foil" aria-hidden="true" />
      <div className="rc-top">
        <span className="rc-tier">
          <TierEmblem tier="Gold" />
          Gold
        </span>
        <span className="rc-ovr">
          <b>78</b>
          <small>RATING</small>
        </span>
      </div>
      <div className="rc-portrait rc-portrait-example" aria-hidden="true" />
      <div className="rc-name">Your name</div>
      <div className="rc-arch">
        {/* The example has no real standout attribute, so it shows the balanced pentagon. */}
        <ArchetypeIcon archetype="All-Rounder" />
        Your archetype
      </div>
      <div className="rc-attrs">
        {bars.map(([label, v]) => (
          <div key={label} className={`rc-attr${v === top ? " hi" : ""}`}>
            <span className="n">{label}</span>
            <span className="bar">
              <i style={{ width: `${v}%` }} />
            </span>
            <span className="val">{v}</span>
          </div>
        ))}
      </div>
      <div className="rc-trend">
        <span className="rc-trend-label">Weekly km</span>
        <Spark values={[9, 14, 11, 17, 13, 21]} />
      </div>
      <div className="rc-foot">
        <span className="stats">
          <b>184 km</b> · <b>21</b> longest · <b>5:12</b>/km
        </span>
        <span className="brand">runyoursongs</span>
      </div>
      <div className="rc-season">12-week form</div>
      <span className="rc-example-chip">Example</span>
    </div>
  );
}

export default function CardReveal({
  connected,
  justConnected,
  children,
}: {
  connected: boolean;
  justConnected: boolean;
  children: ReactNode;
}) {
  // Face-down unless we're already connected and this isn't the post-callback reveal.
  const [showBack, setShowBack] = useState(connected ? justConnected : true);

  useEffect(() => {
    if (!connected || !justConnected) return;
    // Let the page settle, then turn the card over.
    const t = window.setTimeout(() => setShowBack(false), 650);
    return () => window.clearTimeout(t);
  }, [connected, justConnected]);

  return (
    <div className="card-flip">
      <div className={`card-flip-inner${showBack ? " show-back" : ""}`}>
        <div className="card-face card-face-front" aria-hidden={showBack}>
          {children}
        </div>

        <div className="card-face card-face-back" aria-hidden={!showBack}>
          {/* Two different back faces, because they do different jobs. Signed out, the back is a
              worked example: showing the payoff converts better than hiding it behind a locked
              placeholder. Once connected it becomes the medallion card back, which is only ever
              seen for the moment the card turns over. */}
          {connected ? (
            <div className="card-back">
              {/* The medallion is a background image on an empty span (not an <img>) so a missing
                  file degrades to the plain card rather than a broken-image icon. */}
              <span className="card-back-mark" aria-hidden="true" />
              <p className="card-back-title">Your runner card</p>
              <p className="card-back-body">
                Turning it over: your <strong>rating</strong> and tier, an
                archetype, and four attributes from your last 12 weeks of
                running.
              </p>
              <span className="card-back-foot" aria-hidden="true">
                runyoursongs
              </span>
            </div>
          ) : (
            <>
              <ExampleCard />
              <a
                className="card-example-cta"
                href={`${BASE_PATH}/api/auth/strava/login`}
              >
                Connect Strava to see yours
              </a>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
