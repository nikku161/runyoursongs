# Experience Plan — from "mathematically correct" to "best run of your life"

## The diagnosis

The engine now filters and scores on six dimensions, and the playlists are *defensible* —
but defensible isn't the product. Two findings from real data explain the gap:

1. **Audio features cannot see meaning.** "Chedkhaniyaan" (a classical-romance duet from
   a period drama) sits *closer* to the centroid of your own hand-picked run songs
   (distance 0.18) than "Fikar Not" (0.43), a genuinely great fast pick. Measured on
   energy/valence/danceability/acousticness, the wrong song looks more right than the
   right song. No re-weighting of these numbers fixes that — the wrongness is semantic
   (what the song *is about*, its cultural register), not acoustic.
2. **Your actual taste is stricter than our bounds.** Your hand-made run playlists
   ("10KM", "NIKE RUN PLAYLIST", "Gym", 32 tracks) have **median acousticness 0.05**
   — while our intervals cap allows 0.40. And their median BPM is 136: when *you* pick
   run music by hand, you pick hype first and cadence second.

History agrees: Spotify itself built pure cadence-matching (the 2015 Running feature,
tempo-adapted to your steps) and [retired it in 2018 as "vastly underused"](https://community.spotify.com/t5/Content-Questions/Retirement-of-our-Running-Feature/td-p/4383603).
BPM sync alone is a feature, not an experience.

## What the research says

The dominant body of work is Costas Karageorghis's (Brunel University) — see the
[two-part review in IJSEP / PMC](https://pmc.ncbi.nlm.nih.gov/articles/PMC3339577/) and
[the elite-triathlete study](https://pubmed.ncbi.nlm.nih.gov/21803652/):

- **Synchronous music** (beat matched to stride) cuts perceived exertion ~10% at
  submaximal intensity and improved **time-to-exhaustion by 18–19%**; it also improves
  running economy (lower oxygen cost). → cadence matching stays core for easy/long/tempo.
- **Above the anaerobic threshold music stops reducing perceived exertion.** → for
  intervals, music's job is *psych-up and recovery*, not pace regulation. An interval
  playlist should be built differently, not just faster.
- **Motivational quality is personal**: the framework weighs rhythm response, musicality,
  *cultural impact*, and *personal association*. Familiar, personally-loved music
  outperforms objectively "motivational" music. → the runner's own favourites belong in
  the playlist, placed deliberately.

## The five levers (build order)

### 1. Favourite-songs guarantee — `/me/top/tracks` (VERIFIED WORKING in dev mode)
Pull top 50 tracks at all three time ranges (short/medium/long term). Build an affinity
score (rank-weighted, recency-weighted). **Guarantee**: every playlist includes 2–4 of
the runner's top tracks that pass the safety bounds — placed at the psychologically hard
spots (see lever 4), not randomly. This is the single fastest "it knows me" win.

### 2. Trust their own curation
- Any track the runner *already put in a run/gym playlist* gets a large scoring boost —
  they pre-approved it for exactly this context. (Detected by playlist-name keywords:
  run, gym, 10k, workout, etc.)
- Derive per-feature caps from their curation instead of hand-tuned constants: e.g.
  intervals/tempo acousticness cap = 75th percentile of their own run songs (≈0.15 for
  this user — which correctly excludes Chedkhaniyaan at 0.22 and "Ranjha Ranjha
  Unplugged", while keeping their real picks).

### 3. Claude semantic vibe pass — the missing "human understanding"
One-time batch classification of the library (title + artist) by Claude:
`vibe ∈ {hype, steady-groove, feel-good, romantic-ballad, devotional, sad, chill}` +
`runWorthiness 0–10` + confidence. Claude *knows* Chedkhaniyaan is a Bandish Bandits
classical-romance piece and Dhan Te Nan is a heist-film hype anthem — precisely the
distinction no audio feature or Last.fm tag in this catalog captures. Cached forever in
SQLite like BPM (~1,400 tracks ≈ 30 batched calls, run once, pennies with a small model).
This also makes the product literally what the pitch says: *connected to Claude*.
Semantic vibe becomes a heavily-weighted scoring dimension; `romantic-ballad / devotional
/ sad` become hard vetoes for tempo/intervals.

### 4. Journey arc v2 — the run as a narrative
Replace the naive energy-ascending sort:
- **Easy/long**: settle-in opener (moderate, familiar) → steady groove → **mid-run lift
  at ~60–70% distance** (this is where motivation dips on long runs — place one of the
  runner's absolute favourites exactly here) → strong finisher.
- **Tempo**: short ramp (1 track) → sustained high block → anthem closer.
- **Intervals** (research-driven redesign): music can't cut RPE above threshold, so
  structure for psych-up — highest-hype tracks, favourites front-loaded at rep starts,
  steadier tracks in recovery positions.
- **BPM continuity**: within the arc's constraints, order to minimise adjacent-track BPM
  jumps (no jarring 92→180 cuts).
- Playlist length fitted to the planned run duration from the Strava profile.

### 5. Post-run learning loop
- Add the `user-read-recently-played` scope (needs ONE re-auth click from the runner),
  then after each Strava run, compare what was actually played during the run window vs.
  the playlist: **skipped songs get auto-demoted** for future generations. The system
  quietly learns each runner's taste from behaviour, no UI needed.
- Plus `excludes.json` as an immediate manual veto (one line per track) for anything the
  runner explicitly never wants again.

## What this needs from the user
- One Spotify re-auth when lever 5 lands (new scope). Nothing else — no new keys.

## Sources
- [Music in the exercise domain: review & synthesis (Karageorghis & Priest, PMC)](https://pmc.ncbi.nlm.nih.gov/articles/PMC3339577/)
- [Effects of synchronous music on treadmill running among elite triathletes (Terry et al.)](https://pubmed.ncbi.nlm.nih.gov/21803652/)
- [Spotify's Running feature retirement notice](https://community.spotify.com/t5/Content-Questions/Retirement-of-our-Running-Feature/td-p/4383603)
- [A deep dive into Spotify's running playlists (CITIUS Mag)](https://citiusmag.com/articles/spotifys-running-playlists)
