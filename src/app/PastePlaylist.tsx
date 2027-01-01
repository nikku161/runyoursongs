"use client";

import { useState } from "react";
import { BASE_PATH } from "@/lib/basePath";

interface Track {
  id: string;
  name: string;
  artist: string;
  bpm: number;
}
interface Group {
  key: string;
  label: string;
  cadenceMin: number;
  cadenceMax: number;
  tracks: Track[];
}
interface Result {
  name: string;
  total: number;
  resolved: number;
  groups: Group[];
}

// Spotify link types we can't sort, and why. A playlist is the only readable kind: albums and
// tracks aren't playlists, and Liked Songs / private playlists need that user's own OAuth.
const WRONG_KIND: Record<string, string> = {
  album: "That’s an album link. Paste a playlist link instead — one with “/playlist/” in it.",
  track: "That’s a single track. Paste a whole playlist link — one with “/playlist/” in it.",
  artist: "That’s an artist page. Paste one of their playlists instead.",
  show: "That’s a podcast. Only music playlists can be sorted by tempo.",
  episode: "That’s a podcast episode. Only music playlists can be sorted by tempo.",
};

/** Null when the input looks like a playlist; otherwise the reason it can't be used. */
function linkProblem(raw: string): string | null {
  const s = raw.trim();
  if (/playlist[/:][A-Za-z0-9]+/.test(s)) return null;
  const kind =
    /open\.spotify\.com\/(?:intl-[a-z-]+\/)?(album|track|artist|show|episode)\//i.exec(s) ??
    /spotify:(album|track|artist|show|episode):/i.exec(s);
  if (kind) return WRONG_KIND[kind[1].toLowerCase()];
  if (/liked|saved/i.test(s)) {
    return "Liked Songs can’t be read by anyone but you — that’s a Spotify rule. Paste a public playlist instead.";
  }
  return "That doesn’t look like a Spotify playlist link — it should have “/playlist/” in it.";
}

export default function PastePlaylist({
  canCreate = false,
}: {
  canCreate?: boolean;
}) {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{ label: string; url: string }[]>([]);
  const [createMode, setCreateMode] = useState<"user" | "app" | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

  // Turn the buckets into real playlists: in the visitor's own account if they're connected,
  // otherwise in the app's account for them to Save (♥). Idempotent server-side for the user path.
  async function createPlaylists() {
    const groups = (result?.groups ?? [])
      .filter((g) => g.tracks.length > 0)
      .map((g) => ({ label: g.label, trackIds: g.tracks.map((t) => t.id) }));
    if (!name.trim() || groups.length === 0) return;
    setCreating(true);
    setCreateError(null);
    try {
      const res = await fetch(`${BASE_PATH}/api/segregate/create`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), groups }),
      });
      const b = (await res.json().catch(() => ({}))) as {
        error?: string;
        detail?: string;
        message?: string;
        mode?: "user" | "app";
        created?: { label: string; url: string }[];
      };
      if (!res.ok) {
        setCreateError(
          b.error === "spotify_not_allowlisted"
            ? "This Spotify account isn’t on the app’s allow-list yet."
            : b.error === "rate_limited"
              ? (b.message ?? "Daily limit reached — try Copy links instead.")
              : b.error === "create_unavailable"
                ? "Direct creation isn’t set up — use Copy links below."
                : b.detail || "Couldn’t create the playlists — please try again.",
        );
      } else {
        setCreated(b.created ?? []);
        setCreateMode(b.mode ?? null);
      }
    } catch {
      setCreateError("Network error — please try again.");
    } finally {
      setCreating(false);
    }
  }

  // Keyless flows can't write to a Spotify account, but the desktop app accepts
  // pasted track links — so copying a group's links lets the user drop them into a
  // new playlist in one paste. Falls back to execCommand where the async Clipboard
  // API is blocked (non-secure contexts, some in-app webviews).
  async function copyText(text: string): Promise<boolean> {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      /* fall through to the legacy path */
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }

  async function copyGroup(g: Group) {
    const links = g.tracks.map((t) => `https://open.spotify.com/track/${t.id}`).join("\n");
    if (await copyText(links)) {
      setCopied(g.key);
      setTimeout(() => setCopied((c) => (c === g.key ? null : c)), 2000);
    } else {
      setError("Couldn't copy automatically — tap a track link to open it, or copy manually.");
    }
  }

  async function go() {
    if (!url.trim()) return;
    // Only playlist links can be read (parsePlaylistId matches /playlist/ only). Catch the other
    // Spotify link types here so they get a message that names the actual problem, instead of the
    // server's misleading "make sure it's public".
    const problem = linkProblem(url);
    if (problem) {
      setError(problem);
      setResult(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${BASE_PATH}/api/segregate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playlistUrl: url.trim() }),
      });
      if (!res.ok) {
        const b = (await res.json().catch(() => ({}))) as { detail?: string };
        setError(b.detail ?? "Couldn't read that playlist — make sure the link is public.");
        setResult(null);
      } else {
        const data = (await res.json()) as Result;
        setResult(data);
        setName(data.name); // default the create-playlist name to the source playlist's
        // Remember this playlist so the Cover story template can pre-fill it (see StoryStudio).
        try {
          window.localStorage.setItem("rys:lastPlaylist", url.trim());
        } catch {
          /* localStorage can be disabled (private mode); pre-fill is a nicety, so ignore */
        }
        setCreated([]);
        setCreateMode(null);
        setCreateError(null);
      }
    } catch {
      setError("Network error — please try again.");
    } finally {
      setLoading(false);
    }
  }

  const shown = result?.groups.filter((g) => g.tracks.length > 0) ?? [];

  return (
    <>
      <input
        className="paste-input"
        type="url"
        placeholder="https://open.spotify.com/playlist/…"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
      />
      <button className="btn btn-solid" onClick={go} disabled={loading}>
        {loading ? "Reading…" : "Sort by cadence"}
      </button>

      {error && <p className="hint">{error}</p>}

      {result && (
        <div className="track-list">
          <p className="hint">
            {result.name} — {result.resolved}/{result.total} tracks had a BPM.
          </p>
          {shown.length === 0 ? (
            <p className="hint">No tracks matched a run cadence.</p>
          ) : (
            <>
            {canCreate ? (
              <div className="paste-create">
                <p className="hint">
                  <strong>Turn these into playlists</strong> — one per run type, straight into Spotify.
                </p>
                <input
                  className="paste-input"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Playlist name"
                />
                <button
                  className="btn btn-solid"
                  onClick={createPlaylists}
                  disabled={creating || !name.trim()}
                >
                  {creating ? "Creating…" : "Create playlists"}
                </button>
                {createError && <p className="hint">{createError}</p>}
                {created.length > 0 && (
                  <div className="paste-create-done">
                    <p className="hint">
                      {createMode === "app"
                        ? "Done ✓ — open each one in Spotify:"
                        : "Created in your Spotify ✓ — open:"}
                    </p>
                    {created.map((c) => (
                      <a key={c.label} href={c.url} target="_blank" rel="noreferrer">
                        {name} — {c.label} ↗
                      </a>
                    ))}
                    {/* These live in our Spotify account, so tapping Save only *follows* them —
                        if we clear them out later they'd vanish from the follower's library too.
                        Copying the songs into their own playlist is the only way to truly keep it. */}
                    {createMode === "app" ? (
                      <p className="keep-note">
                        <strong>To keep one for good:</strong> open it, select all the songs, then{" "}
                        <strong>Add to playlist → your own</strong>. That makes a copy that’s yours.
                        Save (♥) only follows ours, and we clear these out after 90 days.
                      </p>
                    ) : null}
                  </div>
                )}
                <hr className="rule" />
              </div>
            ) : null}
            <p className="hint">
              {canCreate ? "Or copy them" : "To save a group"}: hit{" "}
              <strong>Copy links</strong>, make a new playlist in the Spotify desktop app, and
              paste — every song drops in at once.
            </p>
            {shown.map((g) => (
              <div className="vibe-block" key={g.key}>
                <div className="vibe-label" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.6rem" }}>
                  <span>
                    {g.label} · {g.cadenceMin}–{g.cadenceMax} spm · {g.tracks.length}
                  </span>
                  <button type="button" className="byo-copy" onClick={() => copyGroup(g)}>
                    {copied === g.key ? "Copied ✓" : "Copy links"}
                  </button>
                </div>
                {g.tracks.map((t) => (
                  <div className="track" key={t.id}>
                    <span className="name">
                      <a
                        href={`https://open.spotify.com/track/${t.id}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {t.name} — {t.artist}
                      </a>
                    </span>
                    <span className="bpm">{t.bpm} bpm</span>
                  </div>
                ))}
              </div>
            ))}
            </>
          )}
        </div>
      )}
    </>
  );
}
