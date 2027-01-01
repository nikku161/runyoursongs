"use client";

import { useEffect, useState } from "react";
import { BASE_PATH } from "@/lib/basePath";
import { buildWorkout } from "@/engine/metrics";

type RunKey = "easy" | "long" | "tempo" | "intervals";

const RUN_TYPES: { key: RunKey; label: string; minutes: number }[] = [
  { key: "easy", label: "Easy", minutes: 35 },
  { key: "long", label: "Long", minutes: 75 },
  { key: "tempo", label: "Tempo", minutes: 30 },
  { key: "intervals", label: "Intervals", minutes: 25 },
];

interface Track {
  id: string;
  name: string;
  artist: string;
  bpm: number | null;
  genre: string | null;
  vibe: string | null;
  favourite: boolean;
}
interface GenerateResult {
  playlistUrl: string;
  wasUpdate: boolean;
  shareSlug: string;
  runType: string;
  minutes: number;
  trackCount: number;
  tracks: Track[];
}
interface CadenceTarget {
  key: string;
  label: string;
  cadenceMin: number;
  cadenceMax: number;
}

export default function RunExperience() {
  const [run, setRun] = useState<RunKey>("easy");
  const [minutes, setMinutes] = useState(35);
  const [loading, setLoading] = useState(false);
  const [stage, setStage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GenerateResult | null>(null);
  const [profile, setProfile] = useState<CadenceTarget[] | null>(null);
  const [threshold, setThreshold] = useState<number | null>(null);
  const [shareOpen, setShareOpen] = useState(false);

  useEffect(() => {
    fetch(`${BASE_PATH}/api/profile`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { cadenceTargets?: CadenceTarget[]; thresholdPaceSecPerKm?: number | null } | null) => {
        if (d?.cadenceTargets) setProfile(d.cadenceTargets);
        if (d && "thresholdPaceSecPerKm" in d) setThreshold(d.thresholdPaceSecPerKm ?? null);
      })
      .catch(() => {});
  }, []);

  const workout = buildWorkout(run, threshold, minutes);

  function pick(rt: (typeof RUN_TYPES)[number]) {
    setRun(rt.key);
    setMinutes(rt.minutes);
  }

  async function generate() {
    setLoading(true);
    setError(null);
    setShareOpen(false);
    setStage("Reading your library…");
    // Cosmetic staged progress — the request is a single call, but a 10-30s wait
    // with no feedback feels broken.
    const t1 = setTimeout(() => setStage("Scoring your songs…"), 4000);
    const t2 = setTimeout(() => setStage("Building the arc…"), 9000);
    try {
      const res = await fetch(`${BASE_PATH}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runType: run, minutes }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          error?: string;
          message?: string;
          detail?: string;
        };
        setError(
          body.error === "no_matching_tracks"
            ? "No matching tracks for this run — try another type or a different length."
            : body.error === "spotify_not_connected"
              ? "Spotify needs reconnecting."
              : body.error === "spotify_not_allowlisted"
                ? "This Spotify account isn’t on the app’s allow-list yet. The app owner has to add it in the Spotify dashboard (Settings → User Management) — a hard 5-user limit. To skip that, use “Paste a playlist” instead: no login, no allow-list."
                : body.message ||
                  (body.detail
                    ? `Couldn't build the playlist: ${body.detail}`
                    : "Couldn't build the playlist. Please try again."),
        );
        setResult(null);
      } else {
        setResult((await res.json()) as GenerateResult);
      }
    } catch {
      setError("Network error — please try again.");
    } finally {
      clearTimeout(t1);
      clearTimeout(t2);
      setLoading(false);
      setStage("");
    }
  }

  // The journey arc already clubs same-vibe songs into contiguous runs, so we just
  // group consecutive tracks that share a vibe into labelled blocks (mockup shape).
  const blocks: { vibe: string; tracks: Track[] }[] = [];
  if (result) {
    for (const t of result.tracks) {
      const v = t.vibe ?? "steady-groove";
      const last = blocks[blocks.length - 1];
      if (last && last.vibe === v) last.tracks.push(t);
      else blocks.push({ vibe: v, tracks: [t] });
    }
  }

  const shareUrl =
    result && typeof window !== "undefined"
      ? `${window.location.origin}${BASE_PATH}/p/${result.shareSlug}`
      : result
        ? `${BASE_PATH}/p/${result.shareSlug}`
        : "";

  return (
    <>
      <div className="reveal open">
        <hr className="rule" />
        <p className="eyebrow">Pick your run</p>
        <div className="chip-row">
          {RUN_TYPES.map((rt) => (
            <button
              key={rt.key}
              className={`chip${run === rt.key ? " active" : ""}`}
              onClick={() => pick(rt)}
            >
              {rt.label}
            </button>
          ))}
        </div>

        <div className="minutes-row">
          <span>Duration</span>
          <div style={{ display: "flex", alignItems: "center", gap: "0.7rem" }}>
            <span className="val">{minutes} min</span>
            <div className="stepper">
              <button onClick={() => setMinutes((m) => Math.max(10, m - 5))} aria-label="Fewer minutes">
                −
              </button>
              <button onClick={() => setMinutes((m) => m + 5)} aria-label="More minutes">
                +
              </button>
            </div>
          </div>
        </div>

        <div className="workout">
          <div className="workout-head">
            <span className="workout-title">{workout.title}</span>
            <span className="workout-tag">your session</span>
          </div>
          <ul className="workout-steps">
            {workout.steps.map((s, i) => (
              <li key={i}>
                <span className="ws-label">{s.label}</span>
                <span className="ws-target">
                  {s.targetPace ? (
                    <>
                      <b>{s.targetPace}</b> · {s.effort}
                    </>
                  ) : (
                    s.effort
                  )}
                </span>
              </li>
            ))}
          </ul>
          <p className="hint workout-note">{workout.note}</p>
        </div>

        <div className="btn-row pair">
          <button className="btn btn-solid" onClick={generate} disabled={loading}>
            {loading ? "Building…" : "Generate"}
          </button>
          <button className="btn btn-outline" onClick={generate} disabled={loading || !result}>
            Refresh
          </button>
        </div>

        {loading && <p className="hint">{stage}</p>}
        {error && !loading && <p className="hint">{error}</p>}

        {result && !loading && (
          <>
            <div className="track-list">
              {blocks.map((b, i) => (
                <div className="vibe-block" key={i}>
                  <div className="vibe-label">
                    <span className={`vibe-dot ${b.vibe}`} />
                    {b.vibe.replace("-", " ")}
                  </div>
                  {b.tracks.map((t) => (
                    <div className="track" key={t.id}>
                      <span className="name">
                        {t.name} — {t.artist}
                        {t.favourite && <span className="fav">★ FAV</span>}
                      </span>
                      <span className="bpm">{t.bpm ?? "?"} bpm</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>

            <a className="btn btn-solid" href={result.playlistUrl} target="_blank" rel="noreferrer">
              Open in Spotify
            </a>
            <div className="spacer-sm" />
            <button className="btn btn-outline" onClick={() => setShareOpen(true)}>
              Share this playlist
            </button>
            {shareOpen && (
              <div className="share-box visible">
                <span className="label">Shareable link</span>
                <span>{shareUrl}</span>
              </div>
            )}
          </>
        )}
      </div>

      {profile && (
        <div className="reveal open">
          <hr className="rule" />
          <p className="eyebrow">Your runner profile</p>
          <div className="profile-grid">
            {profile.map((c) => (
              <div key={c.key}>
                <div className="stat-label">{c.label} cadence</div>
                <div className="stat-value">
                  {c.cadenceMin}–{c.cadenceMax} <span className="unit">spm</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
