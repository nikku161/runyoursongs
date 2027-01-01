import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPlaylistBySlug, type PlaylistSnapshot } from "@/lib/playlists";
import { logError } from "@/lib/log";
import { BASE_PATH } from "@/lib/basePath";

export const dynamic = "force-dynamic";

async function load(slug: string): Promise<{ isPublic: boolean; snapshot: PlaylistSnapshot } | null> {
  try {
    return await getPlaylistBySlug(slug);
  } catch (e) {
    // Surface the DB error instead of silently 404-ing (slop-scan: error-obscuring catch).
    logError("p/[slug]/load", e);
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const p = await load(slug);
  if (p?.isPublic) {
    const s = p.snapshot;
    return {
      title: `${s.name} — ${s.cadenceFitPct}% cadence match, ${s.tracks.length} tracks`,
      description: `A ${s.runType.toLowerCase()} playlist (${s.cadenceMin}–${s.cadenceMax} spm)${
        s.dominantGenre ? `, mostly ${s.dominantGenre}` : ""
      }. Built by runyoursongs.`,
    };
  }
  return { title: "Run playlist — runyoursongs" };
}

export default async function SharePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = await load(slug);
  if (!p || !p.isPublic) notFound();
  const s = p.snapshot;

  // The arc already clubs same-vibe songs together; group consecutive ones into blocks.
  const blocks: { vibe: string; tracks: PlaylistSnapshot["tracks"] }[] = [];
  for (const t of s.tracks) {
    const v = t.vibe ?? "steady-groove";
    const last = blocks[blocks.length - 1];
    if (last && last.vibe === v) last.tracks.push(t);
    else blocks.push({ vibe: v, tracks: [t] });
  }

  return (
    <main className="app">
      <div className="content" style={{ maxWidth: 560, margin: "0 auto" }}>
        <p className="hero-tag" style={{ position: "static", marginBottom: "1.5rem" }}>
          run<span>your</span>songs
        </p>
        <p className="eyebrow">{s.runType} run</p>
        <h1 className="headline" style={{ fontSize: "clamp(2rem, 7vw, 2.6rem)" }}>
          {s.name}
        </h1>

        <div className="profile-grid" style={{ marginTop: "1.2rem" }}>
          <div>
            <div className="stat-label">Cadence</div>
            <div className="stat-value">
              {s.cadenceMin}–{s.cadenceMax} <span className="unit">spm</span>
            </div>
          </div>
          <div>
            <div className="stat-label">Cadence fit</div>
            <div className="stat-value">
              {s.cadenceFitPct}
              <span className="unit">%</span>
            </div>
          </div>
          <div>
            <div className="stat-label">Length</div>
            <div className="stat-value">
              {s.minutes} <span className="unit">min</span>
            </div>
          </div>
          <div>
            <div className="stat-label">Tracks</div>
            <div className="stat-value">{s.tracks.length}</div>
          </div>
        </div>

        <div className="track-list">
          {blocks.map((b, i) => (
            <div className="vibe-block" key={i}>
              <div className="vibe-label">
                <span className={`vibe-dot ${b.vibe}`} />
                {b.vibe.replace("-", " ")}
              </div>
              {b.tracks.map((t, j) => (
                <div className="track" key={j}>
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

        <a className="btn btn-solid" href={s.playlistUrl} target="_blank" rel="noreferrer">
          Open in Spotify
        </a>
        <div className="spacer-sm" />
        <a className="btn btn-outline" href={`${BASE_PATH}/`}>
          Build your own run playlist
        </a>

        <footer>
          Vibe classification by <strong>Claude</strong> — cadence pulled straight from Strava.
        </footer>
      </div>
    </main>
  );
}
