import { getSession } from "@/lib/session";
import { getConnectionStatus, type ConnectionStatus } from "@/lib/tokens";
import { userExists } from "@/lib/db";
import PastePlaylist from "./PastePlaylist";
import TreadmillHero from "./TreadmillHero";
import CardReveal from "./CardReveal";
import RunnerCard from "./RunnerCard";
import StoryStudio from "./StoryStudio";
import GoalPlanner from "./GoalPlanner";
import { BASE_PATH } from "@/lib/basePath";

export const dynamic = "force-dynamic";

interface HomeState {
  status: ConnectionStatus;
}

const EMPTY_STATE: HomeState = { status: { spotify: false, strava: false } };

/**
 * Resolve connection state for the current browser. Fault-tolerant: if the session/DB isn't
 * configured the page still renders instead of throwing. Only Strava matters on the hosted
 * site now — the build path is keyless (see the note on the build section below).
 */
async function loadState(): Promise<HomeState> {
  try {
    const session = await getSession();
    if (!session.userId || !(await userExists(session.userId))) return EMPTY_STATE;
    return { status: await getConnectionStatus(session.userId) };
  } catch {
    return EMPTY_STATE;
  }
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; connected?: string }>;
}) {
  const [state, sp] = await Promise.all([loadState(), searchParams]);
  const { status } = state;

  // Map the callback's provider code to a human message; never surface the raw slug.
  const CONNECT_ERROR: Record<string, string> = {
    spotify: "Couldn’t finish connecting to Spotify. Please try again.",
    strava: "Couldn’t finish connecting to Strava. Please try again.",
  };
  const connectError = sp.error
    ? (CONNECT_ERROR[sp.error] ?? "Couldn’t finish connecting. Please try again.")
    : null;

  return (
    <main className="app">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "SoftwareApplication",
            name: "runyoursongs",
            applicationCategory: "MultimediaApplication",
            operatingSystem: "Web",
            description:
              "Sort any public Spotify playlist by tempo into cadence-matched running playlists.",
            offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
          }),
        }}
      />
      <div className="hero">
        <p className="hero-tag">
          run<span>your</span>songs
        </p>

        {/* Strava is optional and separate from the build: it powers the runner card below. */}
        {status.strava ? (
          <span className="hero-strava done">✓ Strava connected</span>
        ) : (
          <a
            className="hero-strava"
            href={`${BASE_PATH}/api/auth/strava/login`}
            aria-label="Connect Strava to get your runner card and race plan"
          >
            Connect Strava
          </a>
        )}

        <TreadmillHero />

        {/* The dek, as floating labels around the runner (keeps the page short). */}
        <div className="hero-bubbles" aria-hidden="true">
          <span className="bub b1">♪ <b>Cadence-matched</b></span>
          <span className="bub b2"><b>Tempo-sorted</b></span>
          <span className="bub b3">Built for <b>real runs</b></span>
          <span className="bub b4">Easy · long · <b>tempo · intervals</b></span>
        </div>

        {/* Research, as a small star chip that links to the study. */}
        <a
          className="hero-star"
          href="https://pubmed.ncbi.nlm.nih.gov/21803652/"
          target="_blank"
          rel="noreferrer"
          aria-label="Research: cadence-synced music added ~19% to runners' time-to-exhaustion — read the study."
        >
          <span className="hero-star-mark">★</span>
          <span>+19% endurance ↗</span>
        </a>
      </div>

      <div className="content">
        <h1 className="headline">
          Run to your <span className="accent">own</span> songs.
        </h1>
        <p className="dek">
          Turn any public Spotify playlist into run playlists sorted by tempo, turn your Strava into
          a running game card, then make a story to share.
        </p>

        {connectError ? (
          <p className="connect-error" role="alert">
            {connectError}
          </p>
        ) : null}

        {/* VP1, the core proposition. Open to everyone: the playlist is read keylessly and the run
            playlists are created in the app's own Spotify account, so no visitor needs a login or an
            allow-list slot. (The personal library build lives in the repo for self-hosters.) */}
        <section className="vp" id="build" aria-labelledby="vp1-title">
          <h2 className="vp-title" id="vp1-title">
            <span className="vp-num" aria-hidden="true">
              1
            </span>
            Any playlist → four run playlists
          </h2>
          <p className="vp-promise">
            Paste a public Spotify playlist. We read every track’s tempo and sort it into easy,
            long, tempo and interval playlists — then <strong>create them in Spotify for you</strong>,
            so there’s nothing to copy song by song.
          </p>
          <p className="vp-note">
            No login needed. Liked Songs and private playlists can’t be read by anyone but you —
            that’s a Spotify rule, so paste a public playlist instead.
          </p>
          <PastePlaylist canCreate={status.spotify || !!process.env.APP_SPOTIFY_USER_ID} />
        </section>

        {/* VP2, the game card. Signed-out visitors see a worked example of the card rather than a
            locked placeholder, so the payoff is visible before we ask for a connection; it turns
            over into their own card right after the callback. */}
        <section className="vp" aria-labelledby="vp2-title">
          <h2 className="vp-title" id="vp2-title">
            <span className="vp-num" aria-hidden="true">
              2
            </span>
            Your running → a game card
          </h2>
          <p className="vp-promise">
            Connect Strava for your <strong>rating</strong> and tier, an archetype, and four
            attributes scored from your last 12 weeks, then share it as a card. Here’s what one
            looks like.
          </p>
          <CardReveal connected={status.strava} justConnected={sp.connected === "strava"}>
            {status.strava ? <RunnerCard /> : null}
          </CardReveal>
        </section>

        {/* VP3, the extras — only once there's Strava data behind them: a share-ready story from any
            run, and a race plan from recent form. */}
        {status.strava ? (
          <section className="vp" aria-labelledby="vp3-title">
            <h2 className="vp-title" id="vp3-title">
              <span className="vp-num" aria-hidden="true">
                3
              </span>
              Make a story to share
            </h2>
            <p className="vp-promise">
              Turn any run into a share-ready story, and get a race plan built from your recent form.
            </p>
            <StoryStudio />
            <GoalPlanner />
          </section>
        ) : null}

        {status.strava ? (
          <p className="hint start-over">
            <a href={`${BASE_PATH}/api/auth/logout`} style={{ textDecoration: "underline" }}>
              Disconnect Strava
            </a>
          </p>
        ) : null}

        <footer>
          Tempo from <strong>ReccoBeats</strong> — your runner card comes straight from{" "}
          <strong>Strava</strong>.
        </footer>
      </div>
    </main>
  );
}
