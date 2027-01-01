"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { BASE_PATH } from "@/lib/basePath";

// "Victory Lap Five" via Spotify's iFrame API (legal — Spotify serves the audio). The stock
// player is visually hidden; the switch is the only control. Anonymous listeners get the ~30s
// preview, logged-in Spotify users get the full track.
const TRACK_URI = "spotify:track:7vV6MiU4BHLuNyu4P87z9k";
const API_SRC = "https://open.spotify.com/embed/iframe-api/v1";

type SpotifyController = {
  play: () => void;
  pause: () => void;
  togglePlay: () => void;
  playFromStart?: () => void;
  seek?: (seconds: number) => void;
  addListener?: (event: string, cb: () => void) => void;
};
type SpotifyIframeApi = {
  createController: (
    el: HTMLElement,
    opts: { uri: string; width?: string | number; height?: string | number },
    cb: (controller: SpotifyController) => void,
  ) => void;
};
// The API hands us `IFrameAPI` once via a global callback. Cache it so a re-mount can reuse it.
let cachedApi: SpotifyIframeApi | null = null;

declare global {
  interface Window {
    onSpotifyIframeApiReady?: (api: SpotifyIframeApi) => void;
  }
}

// Where the song starts. The first few seconds are intro, so skip in to where the track actually
// kicks — the hero is a few-second impression and the main part has to land inside it.
const START_SEC = 5;

/**
 * Start "Victory Lap Five" at START_SEC. playFromStart() resets the position on most clients (the
 * mobile app handoff otherwise resumes wherever it left off), then we seek in once playback has
 * actually begun — seek is only honoured on a playing track, hence the short delay.
 */
function startSong(c: SpotifyController) {
  try {
    if (c.playFromStart) c.playFromStart();
    else c.play();
    if (c.seek) {
      window.setTimeout(() => {
        try {
          c.seek!(START_SEC);
        } catch {
          /* ignore */
        }
      }, 450);
    }
  } catch {
    /* ignore */
  }
}

/**
 * The hero: a looping video of the paper-mâché puppet running on the treadmill (Gemini watermark
 * baked out; the video's dark background already matches the site). It starts PAUSED on the poster
 * frame — the play button flickers to draw the eye — and only runs when clicked, which also starts
 * the hidden Spotify embed of "Victory Lap Five" (the click is the gesture browsers require for
 * audio). If the video can't load, the CSS hero photo behind it shows as the fallback.
 */
export default function TreadmillHero() {
  const [active, setActive] = useState(false); // song/experience off on load (video still autoplays)
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controllerRef = useRef<SpotifyController | null>(null);
  const embedRef = useRef<HTMLDivElement | null>(null);
  const wantPlayRef = useRef(false); // set if the user hits play before the embed is ready
  const readyRef = useRef(false); // Spotify embed only accepts play/pause after its 'ready' event
  const initedRef = useRef(false); // whether the Spotify embed has been built yet

  // Build the hidden Spotify controller. Deliberately NOT on mount (a visitor who never touches
  // the page shouldn't hit Spotify at all) and deliberately NOT on the play click either: building
  // it costs a script fetch plus an iframe load, so starting that chain on the click means playback
  // fires from an async callback seconds later, by which point the browser's user activation has
  // expired and the audio is silently refused. Warming on first interaction (below) means the click
  // finds a ready controller and can start the song inside the gesture.
  const ensureSpotify = useCallback(() => {
    if (initedRef.current) return;
    initedRef.current = true;
    const el = embedRef.current;
    if (!el) return;
    function make(api: SpotifyIframeApi) {
      if (!el || controllerRef.current) return;
      api.createController(el, { uri: TRACK_URI, width: "100%", height: 80 }, (c) => {
        controllerRef.current = c;
        // The embed can't be controlled until it fires 'ready'. If the user already pressed play
        // while it was still loading, start as soon as it is.
        c.addListener?.("ready", () => {
          readyRef.current = true;
          if (wantPlayRef.current) startSong(c);
        });
      });
    }
    if (cachedApi) {
      make(cachedApi);
      return;
    }
    window.onSpotifyIframeApiReady = (api) => {
      cachedApi = api;
      make(api);
    };
    if (!document.querySelector(`script[src="${API_SRC}"]`)) {
      const s = document.createElement("script");
      s.src = API_SRC;
      s.async = true;
      document.body.appendChild(s);
    }
  }, []);

  // Warm the embed on the visitor's first interaction of any kind, so it's ready before they reach
  // the play button. A visitor who never interacts still triggers no Spotify request.
  useEffect(() => {
    const warm = () => ensureSpotify();
    const events = ["pointerdown", "touchstart", "keydown", "scroll", "wheel"] as const;
    for (const e of events) window.addEventListener(e, warm, { once: true, passive: true });
    return () => {
      for (const e of events) window.removeEventListener(e, warm);
    };
  }, [ensureSpotify]);

  function toggle() {
    const next = !active;
    setActive(next);
    const v = videoRef.current;
    if (v) {
      if (next) v.play().catch(() => {});
      else v.pause();
    }
    if (next) {
      wantPlayRef.current = true;
      ensureSpotify(); // no-op if already warmed; a safety net if no interaction fired first
      const c = controllerRef.current;
      // Start inside the click when the embed is ready (the reliable path); otherwise the 'ready'
      // handler starts it as soon as it can.
      if (c && readyRef.current) startSong(c);
    } else {
      wantPlayRef.current = false;
      controllerRef.current?.pause();
    }
  }

  return (
    <>
      <video
        ref={videoRef}
        className="hero-vid"
        src={`${BASE_PATH}/treadmill/run-loop-clean.mp4`}
        poster={`${BASE_PATH}/treadmill/run-loop-poster.jpg`}
        muted
        loop
        playsInline
        preload="metadata"
        aria-hidden="true"
      />
      <button
        type="button"
        className={`hero-switch${active ? " on" : ""}`}
        onClick={toggle}
        // Aiming at the button is the strongest signal yet that a click is coming — warm here too,
        // so even a visitor whose very first interaction is this button gets a ready controller.
        onPointerEnter={ensureSpotify}
        onFocus={ensureSpotify}
        aria-pressed={active}
        aria-label={active ? "Stop the run" : "Start the run"}
      >
        {active ? "◼" : "▶"}
      </button>
      {/* Spotify's createController REPLACES the element it's given, so hand it a throwaway inner
          div inside this React-owned, visually-hidden wrapper. */}
      <div className="tm-embed" aria-hidden="true">
        <div ref={embedRef} />
      </div>
    </>
  );
}
