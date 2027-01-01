# Troubleshooting Playbook

Written so a smaller/cheaper model (Haiku, Sonnet) — or you alone — can fix issues
mechanically. Find your symptom, apply the fix, verify, continue.

## How to use with a cheaper model

1. Switch model: `/model claude-haiku-4-5` (or Sonnet) — save Opus/Fable for design work.
2. Start the prompt with the **context capsule** below, then paste the exact error output.
3. Ask it to follow this file. Switch back up only if the fix requires changing design decisions.

### Context capsule (paste this into any fresh session)

```
Project: runyoursongs (github.com/nikku161/runyoursongs). TypeScript + tsx + Node 26,
no framework yet. Purpose: match Spotify song BPM to a runner's cadence per run type
(easy/long/tempo/intervals) using Strava data, then generate Spotify playlists.
Key facts: Spotify's audio-features API is DEAD (deprecated Nov 2024) — BPM comes from
ReccoBeats API (keyless, accepts Spotify track IDs) cached in bpm-cache.sqlite via
node:sqlite. Spotify auth = PKCE (client ID only, no secret), redirect
http://127.0.0.1:8888/callback, tokens in .spotify-tokens.json (gitignored).
Commands: npm run auth (connect Spotify), npm run spike (library export + BPM coverage
report), npm run typecheck. Docs: PLAN.md (roadmap), ACTIONS.md (my manual steps),
TROUBLESHOOTING.md (fixes). Read those before proposing changes.
```

---

## Environment

| Symptom | Fix |
|---|---|
| `command not found: node` / `npm` | `brew install node`, then retry |
| `command not found: gh` | `brew install gh && gh auth login --web` |
| `git push` → `could not read Username` | `gh auth setup-git`, then push again |
| `npm install` fails on network | retry once; then `npm cache clean --force` and retry |
| tsx/type errors after pulling new code | `npm install` then `npm run typecheck` to see real errors |

## Spotify auth

| Symptom | Fix |
|---|---|
| `Missing SPOTIFY_CLIENT_ID` | `cp .env.example .env`, paste Client ID from developer.spotify.com/dashboard |
| Browser shows `INVALID_CLIENT: Invalid redirect URI` | Dashboard → app → Settings → Redirect URIs must contain EXACTLY `http://127.0.0.1:8888/callback` (127.0.0.1, not localhost; http, not https). Save, retry `npm run auth` |
| `EADDRINUSE ... 8888` | Another process holds the port: `lsof -ti :8888 \| xargs kill`, retry |
| 403 with "user may not be registered" | That Spotify account isn't allowlisted: Dashboard → app → User Management → add their name+email (25 max) |
| Endless "Token refresh failed" loop | `rm .spotify-tokens.json`, then `npm run auth` |
| Login page never opens | Copy the printed URL into the browser manually |
| `403: Active premium subscription required for the owner of the app` on ANY endpoint (even `/me`) | Real Spotify policy: the account that OWNS the developer app must have Spotify Premium — this is not a code bug, don't debug the code. Upgrade that account to Premium, wait a few hours for it to propagate, retry `npm run auth`. Unclear yet whether Stage B (Phase D) end users also need Premium to connect their own accounts — test this once unblocked and record the answer here. Refs: community.spotify.com thread 7368544 |

## Spike / BPM resolution

| Symptom | Fix |
|---|---|
| `Rate limited by Spotify, waiting Ns` | Not an error — it waits and continues. Only act if stuck >10 min: rerun later, cache keeps progress |
| `ReccoBeats batch failed (5xx)` | Transient. Rerun `npm run spike` — resolved tracks are cached, only misses retry |
| Coverage < 60% | Add `GETSONGBPM_API_KEY` to `.env` (free key: getsongbpm.com/api), delete only the negative cache rows: `sqlite3 bpm-cache.sqlite "DELETE FROM bpm_cache WHERE bpm IS NULL"`, rerun spike |
| `bpm-cache.sqlite` corrupted / weird SQLite errors | Delete the file and rerun spike (it's a pure cache — safe to lose, just slower to rebuild) |
| Spike crashes mid-playlist-fetch | Rerun — Spotify fetch restarts, BPM cache persists. If one playlist reliably crashes it, note its name and skip/report |

## Strava

| Symptom | Fix |
|---|---|
| `Missing STRAVA_CLIENT_ID / STRAVA_CLIENT_SECRET` | Add both to `.env` from strava.com/settings/api |
| OAuth error about callback | strava.com/settings/api → Authorization Callback Domain must be `127.0.0.1` locally (domain only, no port/protocol) or your production domain when deployed |
| `EADDRINUSE ... 8889` | Another process holds the port: `lsof -ti :8889 \| xargs kill`, retry `npm run strava-auth` |
| 401 from Strava API | Access tokens live 6h — the code auto-refreshes via `.strava-tokens.json`; if looping, `rm .strava-tokens.json` and re-auth |
| 429 from Strava | Hard limits: ~100 req/15min, 1000/day on new apps. `stravaGet` already waits 60s and retries once; if it keeps happening, wait 15 min before rerunning `npm run profile` |
| No cadence in profile / `avgCadenceSpm: null` everywhere | Your device isn't recording cadence, or activities are manual entries — check one run in the Strava app for a cadence chart. `src/scripts/profile.ts` falls back to generic defaults from `src/engine/runTypes.ts` when this happens |
| A run type shows the wrong runs (e.g. tempo runs bucketed as long) | Classifier logic is in `src/engine/profile.ts` `classify()` — it checks pace (tempo) BEFORE distance (long) on purpose, since a long run is long *at an easy effort*. If misclassifying, the athlete's own median pace/distance may be skewed by too few samples — needs more weeks of data (`WEEKS` const in `src/scripts/profile.ts`), not a code fix |
| Cadence numbers look exactly half of what Strava's app shows | Don't "fix" this — Strava's API reports single-leg cadence for runs; `src/strava/activities.ts` already multiplies by 2 to get true steps/min. If it looks halved AGAIN on top of that, something double-corrected — check for an extra `*2` |

## Deploy (once built)

| Symptom | Fix |
|---|---|
| OAuth works locally, fails in production | Production callback URLs missing: Spotify dashboard needs the `https://<app>.vercel.app/...` redirect URI; Strava needs the vercel.app domain |
| Works for you, 403 for a friend | Friend not in Spotify User Management allowlist (Phase D1 in ACTIONS.md) |
| Vercel build fails | Read the build log's FIRST error, reproduce locally with the same command, fix, push |
| Env var undefined in production | Vercel → Settings → Environment Variables; after adding, REDEPLOY (vars don't apply to old builds) |

## When to escalate back to a bigger model

- The fix requires changing architecture (new data source, new auth flow, schema change).
- Same symptom returns 3+ times after applying the listed fix.
- Anything involving deleting user data or rotating secrets.
