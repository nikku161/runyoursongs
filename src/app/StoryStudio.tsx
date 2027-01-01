"use client";

import { useCallback, useEffect, useState } from "react";
import { BASE_PATH } from "@/lib/basePath";
import { fmtPace, fmtDuration, fmtDate, type RunShare } from "@/lib/runShare";

interface RunRow {
  id: number;
  name: string;
  dateISO: string;
  distanceKm: number;
}

type Template = "cover" | "bold" | "route" | "photo";

const TEMPLATES: { key: Template; label: string; blurb: string }[] = [
  { key: "cover", label: "Cover", blurb: "Your playlist art + cadence as BPM" },
  { key: "route", label: "Route", blurb: "Your GPS trace, glowing" },
  { key: "bold", label: "Bold", blurb: "Big numbers on a dark card" },
  { key: "photo", label: "Photo", blurb: "Your Strava photo behind the stats" },
];

function Skeleton() {
  return (
    <div className="story-studio" aria-hidden="true">
      <div className="skel sk-stats" />
      <div className="skel sk-btn" />
    </div>
  );
}

/**
 * The post-run story studio: shows the latest run, and on "Create story" expands into a picker for
 * ANY run (all-time, paged from Strava) and three ready-to-post templates — Bold, Route (GPS art)
 * and Photo (the run's own Strava photo). Each is a live preview you can download or open.
 */
export default function StoryStudio() {
  const [run, setRun] = useState<RunShare | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const [open, setOpen] = useState(false);
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [page, setPage] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loadingRuns, setLoadingRuns] = useState(false);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [template, setTemplate] = useState<Template>("cover");
  const [playlist, setPlaylist] = useState("");
  const [prefilled, setPrefilled] = useState(false);

  const load = useCallback(() => {
    setError(false);
    setLoading(true);
    fetch(`${BASE_PATH}/api/share/run`)
      .then((r) => {
        if (!r.ok) throw new Error("share request failed");
        return r.json();
      })
      .then((d: { run?: RunShare | null; isNew?: boolean } | null) => {
        if (d?.run) {
          setRun(d.run);
          setIsNew(!!d.isNew);
          setSelectedId(d.run.id);
        }
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loadRuns = useCallback((next: number) => {
    setLoadingRuns(true);
    fetch(`${BASE_PATH}/api/share/runs?page=${next}`)
      .then((r) => r.json())
      .then((d: { runs?: RunRow[]; hasMore?: boolean } | null) => {
        if (d?.runs) {
          setRuns((prev) => {
            const seen = new Set(prev.map((x) => x.id));
            return [...prev, ...d.runs!.filter((x) => !seen.has(x.id))];
          });
          setHasMore(!!d.hasMore);
          setPage(next);
        }
      })
      .finally(() => setLoadingRuns(false));
  }, []);

  function openStudio() {
    setOpen(true);
    if (runs.length === 0) loadRuns(1);
    // Pre-fill the Cover playlist with the one the visitor just sorted on the home page
    // (PastePlaylist stores it). Only when the field is still untouched, so we never clobber typing.
    if (!playlist.trim()) {
      try {
        const saved = window.localStorage.getItem("rys:lastPlaylist");
        if (saved) {
          setPlaylist(saved);
          setPrefilled(true);
        }
      } catch {
        /* localStorage unavailable; the field just stays empty */
      }
    }
  }

  if (loading) return <Skeleton />;
  if (error)
    return (
      <div className="card-note">
        <p className="card-note-title">Couldn’t load your runs</p>
        <button type="button" className="card-note-retry" onClick={load}>
          Try again
        </button>
      </div>
    );
  if (!run) return null;

  const activeId = selectedId ?? run.id;
  const coverQ =
    template === "cover" && playlist.trim() ? `&playlist=${encodeURIComponent(playlist.trim())}` : "";
  const previewUrl = `${BASE_PATH}/api/share/run/image?id=${activeId}&template=${template}${coverQ}`;
  const selectedRow = runs.find((r) => r.id === activeId);
  const selectedLabel = selectedRow
    ? `${fmtDate(selectedRow.dateISO)} · ${selectedRow.distanceKm.toFixed(2)} km`
    : `${fmtDate(run.dateISO)} · ${run.distanceKm.toFixed(2)} km`;

  return (
    <div className={`story-studio${isNew ? " is-new" : ""}`}>
      <div className="story-head">
        <span className="eyebrow">{isNew ? "🔥 New run — make your story" : "Your last run"}</span>
        <span className="story-date">{fmtDate(run.dateISO)}</span>
      </div>
      <div className="story-stats">
        <span>
          <b>{run.distanceKm.toFixed(2)}</b> km
        </span>
        <span>
          <b>{fmtDuration(run.durationSec)}</b> time
        </span>
        <span>
          <b>{fmtPace(run.paceSecPerKm)}</b> /km
        </span>
        {run.cadenceSpm ? (
          <span>
            <b>{run.cadenceSpm}</b> spm
          </span>
        ) : null}
      </div>

      {!open ? (
        <>
          <button type="button" className="btn btn-solid story-cta" onClick={openStudio}>
            Create story →
          </button>
          <p className="hint">Pick any run and a style — then save it to your story.</p>
        </>
      ) : (
        <div className="studio-body">
          <div className="studio-templates" role="tablist" aria-label="Story style">
            {TEMPLATES.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={template === t.key}
                className={`tpl-chip${template === t.key ? " on" : ""}`}
                onClick={() => setTemplate(t.key)}
              >
                <b>{t.label}</b>
                <small>{t.blurb}</small>
              </button>
            ))}
          </div>

          {template === "cover" ? (
            <div className="studio-cover-input">
              <input
                type="url"
                inputMode="url"
                className="cover-field"
                placeholder="Paste a Spotify playlist link (optional)"
                value={playlist}
                onChange={(e) => {
                  setPlaylist(e.target.value);
                  setPrefilled(false);
                }}
                aria-label="Spotify playlist link for the cover art"
              />
            </div>
          ) : null}

          <div className="studio-preview">
            {/* eslint-disable-next-line @next/next/no-img-element -- generated story image, not a Next asset */}
            <img key={previewUrl} src={previewUrl} alt={`${template} story preview`} />
          </div>
          {template === "cover" ? (
            <p className="hint studio-photo-hint">
              {prefilled
                ? "Using the playlist you just sorted. Edit or clear it to pick another, or leave it for a clean cadence card."
                : "Your run as music: paste a Spotify playlist and we feature the track whose BPM matches your cadence, with its album art. Leave it blank for a clean cadence card."}
            </p>
          ) : null}
          {template === "photo" ? (
            <p className="hint studio-photo-hint">
              Uses this run’s Strava photo. No photo on the run? It falls back to the Bold style.
            </p>
          ) : null}

          <div className="studio-actions">
            <a className="btn btn-solid" href={previewUrl} download={`runyoursongs-${activeId}-${template}.png`}>
              Download
            </a>
            <a className="btn btn-ghost" href={previewUrl} target="_blank" rel="noreferrer">
              Open
            </a>
          </div>

          <div className="studio-runs">
            <p className="studio-runs-label">Choose a run — <b>{selectedLabel}</b></p>
            <div className="run-rail">
              {runs.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={`run-chip${r.id === activeId ? " on" : ""}`}
                  onClick={() => setSelectedId(r.id)}
                  title={r.name}
                >
                  <b>{r.distanceKm.toFixed(1)} km</b>
                  <small>{fmtDate(r.dateISO)}</small>
                </button>
              ))}
              {hasMore ? (
                <button
                  type="button"
                  className="run-chip more"
                  onClick={() => loadRuns(page + 1)}
                  disabled={loadingRuns}
                >
                  {loadingRuns ? "…" : "Load more"}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
