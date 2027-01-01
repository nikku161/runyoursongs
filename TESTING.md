# Testing the web app

Run these on the machine that has real credentials in its local `.env.local` (Spotify,
Strava, Neon, Anthropic). Nothing here is destructive to your Spotify account beyond
creating/updating an "… (Auto)" playlist you can delete.

## 0. Setup (run after every pull)

```bash
git pull
npm install
npm run migrate        # idempotent — safe to re-run; picks up new tables/columns
npm run seed-caches    # warms the shared caches (304 vibes + local bpm-cache.sqlite if present)
npm run dev            # http://127.0.0.1:3000
```

`.env.local` (see `.env.example` for the annotated list):
- `APP_URL=http://127.0.0.1:3000`
- `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET`, `STRAVA_CLIENT_ID` / `STRAVA_CLIENT_SECRET`
- `DATABASE_URL` (Neon), `TOKEN_ENCRYPTION_KEY`, `SESSION_SECRET`
- `ANTHROPIC_API_KEY` (optional — only classifies tracks not already seeded)
- Optional: `DAILY_CLASSIFY_BUDGET_USD`, `RAZORPAY_BUTTON_ID`, `BMC_URL`

Spotify dashboard → your app → redirect URIs: add
`http://127.0.0.1:3000/api/auth/spotify/callback` **and**
`http://127.0.0.1:3000/api/byo/spotify/callback` (the latter only if you'll test option 3).
Strava → callback domain `127.0.0.1`.

The landing page shows **three options**; test whichever you need.

## 1. Option 1 — log in with Spotify + Strava (capped, full experience)

- [ ] Open `/` → option 1 has **Connect Spotify** + **Connect Strava**.
- [ ] Connect Spotify → approve → "Spotify connected ✓"; connect Strava → "✓".
- [ ] Both connected → run controls + profile card (cadence per run type) appear.
- [ ] Pick a run type + minutes → **Generate** → vibe-grouped tracklist, "Open in Spotify",
      and a real "<Type> Run (Auto)" playlist in your account.
- [ ] **Refresh** → different selection, same settings.
- [ ] **Share this playlist** → a `…/p/<slug>` link; open it logged-out → renders with no login.
- [ ] After a run playing a generated playlist, `POST /api/learn` (with your session cookie)
      → `{processedRuns, skips, completes}`.

**DB check:** `spotify_tokens` + `strava_tokens` each have 1 encrypted row; `playlists` has a
row with `share_slug` + `snapshot`.

## 2. Option 2 — paste a playlist (keyless, no login, no keys)

- [ ] `npm run verify:playlist-read -- "https://open.spotify.com/playlist/<public id>"`
      → ✅ + first tracks (confirms the keyless embed read works for you).
- [ ] On `/`, option 2 → paste a **public** playlist URL → **Segregate** → tracks bucketed into
      Easy/Long/Tempo/Intervals with per-track BPM + Spotify links; `resolved/total` shows
      ReccoBeats coverage.
- [ ] Try a workout playlist (more buckets fill) vs. a slow one (fewer) to sanity-check.

Uses **no** Spotify keys, no login, no DB.

## 3. Option 3 — bring your own Spotify app (uncapped, advanced)

Needs a **second** Spotify app (a fresh one) so you can prove the cap doesn't apply.

- [ ] In option 3, follow the wizard: **Create app** on the dashboard, add the shown
      **Redirect URI** (`…/api/byo/spotify/callback`) exactly, paste **Client ID + Secret** →
      **Save credentials**.
- [ ] Click **Connect your Spotify app** → approve on Spotify (your own app's consent) → back
      on `/` with Spotify connected ✓.
- [ ] Generate as in option 1 — it uses your app's tokens; refresh should keep working.

**DB check:** `byo_spotify` has your row (secret encrypted); `spotify_tokens` has the tokens.

## 4. Guardrails (P4)

- [ ] Hammer generate >20× in a day → clean **429** with a human message; within 10s of a
      previous generate → 429 cooldown.
- [ ] Set `DAILY_CLASSIFY_BUDGET_USD=0`, restart, generate with new (unseeded) tracks →
      generation still works, vibe just scores neutrally (no Claude calls).
- [ ] Hit `/api/segregate` or `/p/<slug>` >30×/min from one IP → **429**.

## 5. SEO / share surfaces (P5)

- [ ] `/robots.txt` allows `/`, `/p/`, disallows `/api/`; `/sitemap.xml` lists the landing
      (+ public share pages); `/llms.txt` serves.
- [ ] Paste a `/p/<slug>` link into WhatsApp/Slack → rich preview with the run type + cadence
      fit + track count (the dynamic OG image).

## 6. Support / tip jar (optional)

- [ ] With `BMC_URL` and/or `RAZORPAY_BUTTON_ID` set, the landing shows the tip-jar section
      with this month's estimated Claude spend + the button(s).

## What to report back
- Which steps passed / failed, with exact error text or a screenshot.
- Generation quality vs. the CLI (same engine).
- Option 2 `resolved/total` ratio and whether buckets looked right.
- Any Spotify endpoint returning 401/403/404 (their API restrictions keep shifting).
