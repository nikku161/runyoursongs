# Spotify Web API compliance and policy status

Last reviewed: 2026-12-25. Against Spotify's "Build with Agents" checklist and the Feb 2026
platform security update.

## Recent Spotify policy changes and how they hit this app

### Feb 2026 "platform security update" (Development Mode / Personal tier)

Account rules (from the 2026-02-06 developer-access blog post, confirmed by press coverage):
- App owner must have **Spotify Premium**, or every request 403s. Signed-in users do not need
  Premium (playback control would, but this app does no playback).
- Max **5** allow-listed test users. Anyone else 403s after a successful sign-in.
- One Development Mode Client ID per account (a later update reportedly raised this to 25, but
  all dev-mode apps under the account **share one quota**). Verify in the Dashboard.
- New Client IDs: rules applied 2026-02-11. Existing integrations: 2026-03-09 (endpoint-access
  changes for existing dev-mode apps were reported as postponed, no firm new date).

Endpoint and field removals (Web API changelog, Feb 2026). Checked against our code:

| Removed / changed | Used here? | Status |
| :- | :- | :- |
| `GET /artists` (batch) | No (we use iTunes for genre) | Safe |
| `GET /tracks` (batch) | No | Safe |
| `GET /artists/{id}/top-tracks` | No | Safe |
| `/playlists/{id}/tracks` → `/items` | Uses `/items` already | Safe |
| `DELETE/PUT /playlists/{id}/followers` → `/me/library` | **Was used in `deletePlaylist`** | **Fixed 2026-12-25** |
| `GET /search` limit max 50→10 | No `/search` calls | Safe |
| user `product`/`email`/`country`, `popularity`, `available_markets` fields | Not read | Safe |
| `/me`, `/me/top/{type}`, `/me/playlists`, `/me/tracks`, `/me/player/*`, `/playlists/{id}` | Yes | Still available |

Net: the app was already well-migrated (ReccoBeats for audio features, iTunes for genre,
`/items` for playlist tracks). The one live break was the playlist unfollow in the prune cron,
now pointed at `DELETE /me/library?uris=spotify:playlist:{id}`.

## Checklist audit (Build with Agents)

- **Auth flow**: Authorization Code, confidential server-side client. Secret is server-only
  (`SPOTIFY_CLIENT_SECRET`), never client-side. PASS.
- **Redirect URIs**: HTTPS in prod, loopback `127.0.0.1` locally, both include `/runyoursongs`.
  PASS. (Guard: `APP_URL` must keep the `/runyoursongs` suffix; see `.env.example`.)
- **Scopes**: least-privilege set in `src/lib/env.ts`; `user-read-email` already dropped. PASS.
- **Token management**: encrypted at rest, refreshed, re-auth on refresh failure. PASS.
- **Rate limits / quota**: 429 now inspects `reason`; `QUOTA_EXCEEDED` stops instead of
  retrying, other 429s honor `Retry-After`. Fixed 2026-12-25 in `src/spotify/client.ts`. PASS.
- **Allow-list / Premium**: understood and documented. Owner-Premium is an account setting to
  verify (see open items). Partial.
- **Endpoints**: only Personal-spec endpoints after the `deletePlaylist` fix. PASS.
- **403 messaging**: currently a generic error string. Could be improved to name the likely
  cause (allow-list / owner-Premium / scope). Nice-to-have, not shipped.
- **Terms (ML/AI)**: RESOLVED 2026-12-25. Vibe is now derived deterministically from ReccoBeats
  audio features; nothing is sent to an LLM. See below.
- **Attribution**: confirm the Spotify logo appears where Spotify content is shown. Not audited
  here; check the UI against the Design Guidelines.

## Resolved: vibe no longer feeds Spotify content to an LLM (Option A, 2026-12-25)

Previously `resolveVibesWeb` / `resolveVibes` sent each track's **name and artist** (Spotify
Content) to Gemini or Claude to classify vibe and run-worthiness, which is precisely what the
Developer Terms forbid. Now:

- `src/vibe/fromFeatures.ts` derives vibe + run-worthiness deterministically from **ReccoBeats**
  audio features (energy, valence, danceability, acousticness, speechiness). ReccoBeats is a
  third party, so this sends nothing to any model.
- Both paths (`src/lib/resolve.ts` web, `src/vibe/classify.ts` CLI) now do cache → features,
  with no LLM calls. Known tracks keep their cached verdict (including older LLM-derived ones in
  the shipped seed cache); only cache misses are classified from features.
- `src/scripts/check-gemini.ts` no longer tests a vibe LLM (Gemini is still used for avatar and
  coach, which run on Strava data, not Spotify content).

Known tradeoff: audio features cannot read lyrics or cultural context, so **devotional is not
detectable** and **romantic/sad are weak proxies**. This was an accepted product decision; the
seed cache mitigates it for already-seen songs. If more nuance is wanted later, a compliant
route is user-supplied tags or a non-Spotify lyrics/metadata source, never Spotify content.
