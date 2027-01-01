# runyoursongs

Turn any public Spotify playlist into run playlists sorted by tempo, and turn your Strava history
into a runner card.

Two things, both free, neither needing you to install anything.

**Paste a playlist, get four.** Give it a public Spotify playlist link. It reads the tempo of every
track and splits them into four playlists matched to run types (easy, long, tempo, intervals),
then builds them on Spotify so you can open them on your phone.

**Connect Strava, get a card.** It reads your last 12 weeks of runs and turns them into a
game-style card: an overall rating, a tier, an archetype, and five attributes (Endurance, Speed,
Consistency, Climb, Engine).

The card scores you against a fixed scale, never against other runners. There are no leaderboards
and no cross-user comparison, on purpose. The only thing worth beating is your own last 12 weeks.

---

## How it works

**Tempo.** BPM comes from [ReccoBeats](https://reccobeats.com) (no API key needed), with an
optional [GetSongBPM](https://getsongbpm.com) fallback. Results are cached forever, since a song's
tempo never changes. Half-time and double-time matches count too, so a 170bpm track also fits a
runner holding 85 steps per minute.

**Run types.** Each of the four playlists targets a cadence band (roughly 158 to 188 spm). These
are fixed bands, not your personal cadence. The paste flow never reads your Strava data, because it
does not ask you to connect Strava at all.

**Vibe.** An optional AI pass sorts tracks by character (hype, steady-groove, feel-good, romantic,
sad, devotional, chill) and by how well each suits an actual run, so a tender ballad does not end up
in your intervals playlist just because it happens to be fast. Without an API key this is skipped
and tracks are scored neutrally.

**The card.** Pure arithmetic on distance, moving time and elevation from Strava's activity
summaries. Engine is a Riegel-normalised 5k-equivalent, which is why it is labelled an estimate:
Strava's API does not expose VO2max.

Deeper notes live in [ARCHITECTURE.md](ARCHITECTURE.md) and [EXPERIENCE.md](EXPERIENCE.md).

---

## What it cannot do

Worth knowing before you invest time in this.

- **Liked Songs cannot be read.** Not by this app, not by any app, for anyone but you. That is a
  Spotify rule, not a limitation we can engineer around.
- **Only public playlist links work.** Album, track, artist, show and episode links are rejected
  with an explanation.
- **Playlists we build for anonymous visitors are deleted after 90 days.** They live in a shared
  service account, so the instructions tell you to duplicate them into your own library (Add to
  playlist, not Save, which only follows ours).
- **Spotify Premium is very likely required on the account that owns the developer app.** This
  project has hit `403 Active premium subscription required for the owner of the app` on ordinary
  endpoints, not just playback. See [TROUBLESHOOTING.md](TROUBLESHOOTING.md). Whether people
  connecting their own accounts also need Premium has never been tested here.
- **Strava Premium is NOT required**, for anyone. The app calls only `/athlete`,
  `/athlete/activities` and `/activities/{id}` and reads only summary fields. Segment efforts,
  leaderboards, zones and streams are the subscription-gated parts of Strava's API, and nothing
  here touches them.
- **The tempo data is a best guess.** ReccoBeats is an estimate, not ground truth from Spotify.

---

## Self-hosting

You do not need to self-host to use the site. This section is for running your own copy.

### Requirements

- **Node 24 or newer.** The CLI uses the built-in `node:sqlite` module.
- A **Neon** Postgres database ([neon.tech](https://neon.tech), free tier is plenty).
- A **Spotify** app, and a **Strava** app if you want the runner card.

### Setup

1. `npm install`

2. `cp .env.example .env.local` and fill it in. Every variable is documented in that file,
   including which ones are actually required. Three things catch people out:

   - **`APP_URL` must include the basePath.** `next.config.ts` sets `basePath: "/runyoursongs"`,
     so use `http://127.0.0.1:3000/runyoursongs`, not `http://127.0.0.1:3000`. The OAuth redirect
     URIs are built from this value, and without the basePath the callback 404s with no useful
     error.
   - **Use `127.0.0.1`, never `localhost`.** Spotify rejects `localhost` redirect URIs.
   - **Strava's Authorization Callback Domain is a bare host.** `127.0.0.1`, with no scheme, port
     or path.

3. Register the redirect URI `{APP_URL}/api/auth/spotify/callback` in the Spotify dashboard.

4. `npm run migrate` to create the tables. This reads `.env.local` first, then `.env`.

5. `npm run dev`, then open `http://127.0.0.1:3000/runyoursongs`.

### Letting anonymous visitors build playlists

Visitors never connect their own Spotify account. Playlists are built in a single service account
that you own, and shared by link. To enable it:

1. Pick or create the Spotify account that will hold them.
2. Add it to your app's allow-list in the dashboard (Settings, then User Management). It is the
   only account that needs a slot.
3. Sign into your own running copy as that account once, so its tokens land in `spotify_tokens`.
4. Read that row's `users.id` and set `APP_SPOTIFY_USER_ID` to it. It is a UUID, not a username.
5. Set `CRON_SECRET`, or the daily prune cron returns 503 and playlists pile up forever.

### Verifying the optional AI pass

```bash
npm run check:gemini
```

The vibe classifier fails silently by design: a bad key, a model name that does not exist, or an
exhausted quota all return nothing, and tracks are then scored neutrally. Playlists still build,
they are just quietly worse. This command checks the key, checks the configured model against what
your key can actually call, and classifies five deliberately different songs end to end.

### The CLI (self-host only)

The project started as a terminal tool, and that engine still exists and still works. It reads your
own Spotify library rather than a pasted link, so it is **not reachable from the hosted site** and
is only usable on a copy you run yourself. The same goes for the `/run` page, which needs one
browser to have both Spotify and Strava connected.

```bash
npm run auth          # one-time: connect Spotify
npm run spike         # export library, resolve BPM, coverage report per run type
npm run strava-auth   # one-time: connect Strava
npm run profile       # recent runs to a personalised cadence/pace profile
npm run generate -- <easy|long|tempo|intervals> [minutes]
npm run seed-vibes    # load the shipped semantic-vibe seed into the cache
```

Unlike the web app's fixed cadence bands, `npm run profile` derives your real cadence per run type
from your last 12 weeks and `npm run generate` uses it.

### Other scripts

```bash
npm run build          # production build
npm run typecheck      # web app
npm run typecheck:engine
npm run seed-caches    # warm the Postgres caches from the shipped seeds
```

---

## Project layout

```
src/app/        Next.js App Router: pages, API routes, React components
src/engine/     Playlist and card logic, shared by the web app and the CLI
src/bpm/        Tempo resolution and its cache
src/vibe/       Semantic classification and its cache
src/spotify/    Spotify API client
src/strava/     Strava API client
src/scripts/    CLI entry points
src/lib/        Web-app plumbing: db, session, tokens, env
```

The engine is shared. `config.ts` is import-safe when bundled, and the HTTP clients get their
credentials from an AsyncLocalStorage context on the server and from token files in the CLI.

---

## Contributing

Issues and pull requests are welcome. Two things are deliberate rather than missing, so please do
not add them:

- **No leaderboards, rankings or cross-user comparison.** The card measures you against a fixed
  scale and against your own history. That is the point of it.
- **No claims the data cannot support.** If a number is an estimate, it is labelled one.

Running `npm run typecheck` and `npm run build` before opening a PR saves a round trip.

---

## Status and licence

Live at [nikhilthakre.com/runyoursongs](https://www.nikhilthakre.com/runyoursongs).

Licensed under the [MIT License](LICENSE).
