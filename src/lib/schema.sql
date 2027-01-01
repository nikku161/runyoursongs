-- P1 schema: users + encrypted provider tokens.
-- The fuller schema (playlists, feedback, shared caches, usage) lands in P2/P4;
-- see WEBAPP.md "Minimal DB schema". gen_random_uuid() is core Postgres 13+.

CREATE TABLE IF NOT EXISTS users (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS spotify_tokens (
  user_id           uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  access_token_enc  text   NOT NULL,
  refresh_token_enc text   NOT NULL,
  expires_at        bigint NOT NULL,   -- epoch ms
  scope             text,
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS strava_tokens (
  user_id           uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  access_token_enc  text   NOT NULL,
  refresh_token_enc text   NOT NULL,
  expires_at        bigint NOT NULL,   -- epoch ms
  athlete_id        bigint,
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- ─────────────────────────────────────────────────────────────────────────────
-- P2: shared caches (global across all users — a song's BPM/vibe/genre is the same
-- for everyone), per-user behavioural feedback, and generated playlists.
-- Ported from the CLI's SQLite tables; resolved_at/updated_at are epoch ms (bigint).
-- ─────────────────────────────────────────────────────────────────────────────

-- Shared. One row per Spotify track — BPM + mood/production features.
CREATE TABLE IF NOT EXISTS bpm_cache (
  spotify_id    text PRIMARY KEY,
  bpm           double precision,   -- null = tried everything and failed (negative cache)
  source        text,
  energy        double precision,
  valence       double precision,
  danceability  double precision,
  acousticness  double precision,
  speechiness   double precision,
  resolved_at   bigint NOT NULL
);

-- Shared. One row per Spotify track — semantic vibe + run-worthiness (0-10).
CREATE TABLE IF NOT EXISTS vibe_cache (
  spotify_id      text PRIMARY KEY,
  vibe            text NOT NULL,
  run_worthiness  double precision NOT NULL,
  resolved_at     bigint NOT NULL
);

-- Shared. Generic genre (iTunes) + mood tags (Last.fm) keyed by "track:<id>" or
-- "artist:<name>". mood_tags is a JSON-encoded string[]; null = not attempted.
CREATE TABLE IF NOT EXISTS tag_cache (
  cache_key   text PRIMARY KEY,
  genre       text,
  mood_tags   text,
  resolved_at bigint NOT NULL
);

-- Per-user. How the runner reacted to each track during real runs.
CREATE TABLE IF NOT EXISTS track_feedback (
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  spotify_id   text NOT NULL,
  skips        integer NOT NULL DEFAULT 0,
  completes    integer NOT NULL DEFAULT 0,
  last_run_id  bigint,
  updated_at   bigint NOT NULL,
  PRIMARY KEY (user_id, spotify_id)
);

-- Per-user. Which Strava runs the learner has already folded in (idempotency).
CREATE TABLE IF NOT EXISTS processed_runs (
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  run_id       bigint NOT NULL,
  processed_at bigint NOT NULL,
  PRIMARY KEY (user_id, run_id)
);

-- Per-user. One row per generated playlist; share_slug drives the public /p/<slug> page.
CREATE TABLE IF NOT EXISTS playlists (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  run_type            text NOT NULL,
  spotify_playlist_id text,
  share_slug          text UNIQUE,
  is_public           boolean NOT NULL DEFAULT true,
  snapshot            jsonb,              -- tracklist + stats, so /p/<slug> renders with no token
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, run_type)
);

-- Added after playlists first shipped; safe to re-run.
ALTER TABLE playlists ADD COLUMN IF NOT EXISTS snapshot jsonb;

-- P4 guardrails. One row per (scope, day): scope is a user_id (per-user generate limit)
-- or 'global' (the shared Claude spend cap). Must be DB-backed — Vercel functions are
-- stateless, so an in-memory counter would reset on every cold start.
CREATE TABLE IF NOT EXISTS usage_daily (
  scope            text NOT NULL,   -- a user_id, or 'global'
  day              date NOT NULL DEFAULT current_date,
  generate_calls   integer NOT NULL DEFAULT 0,
  classify_calls   integer NOT NULL DEFAULT 0,   -- Claude batches (global scope)
  last_generate_at bigint,                       -- epoch ms, for the per-user cooldown
  PRIMARY KEY (scope, day)
);

-- Option 3: a user's OWN Spotify developer app (client id + encrypted secret). Their app
-- is uncapped for them, so this is the unlimited path; we run the OAuth with their creds.
CREATE TABLE IF NOT EXISTS byo_spotify (
  user_id           uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  client_id         text NOT NULL,
  client_secret_enc text NOT NULL,
  updated_at        timestamptz NOT NULL DEFAULT now()
);

-- Invite waitlist for option 1. The Spotify app's Development-Mode allow-list caps option 1
-- at ~25 accounts and there's no API to add users, so this tracks who has asked for a spot.
-- status flips to 'approved' once the owner has added them in the dashboard (User Management).
CREATE TABLE IF NOT EXISTS waitlist (
  user_id       uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  contact_email text NOT NULL,          -- where we email the approval notice
  spotify_email text,                   -- the account email to paste into User Management
  display_name  text,
  status        text NOT NULL DEFAULT 'pending',  -- 'pending' | 'approved'
  created_at    timestamptz NOT NULL DEFAULT now(),
  approved_at   timestamptz
);

-- Public playlists created in the app's service account for anonymous option-2 visitors. Tracked
-- so the prune cron can delete ones older than the retention window (the Spotify API exposes no
-- creation date). The row is removed once the playlist is unfollowed/deleted.
CREATE TABLE IF NOT EXISTS app_playlists (
  spotify_playlist_id text PRIMARY KEY,
  created_at          timestamptz NOT NULL DEFAULT now()
);

-- Post-run share: the Strava activity-create webhook records one row per new run (mapped from
-- the event's owner_id via strava_tokens.athlete_id), so the site can nudge "you just ran — make
-- your story". `shared` flips once the user opens/generates the share image. Idempotent per run.
CREATE TABLE IF NOT EXISTS run_events (
  user_id     uuid   NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  activity_id bigint NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  shared      boolean NOT NULL DEFAULT false,
  PRIMARY KEY (user_id, activity_id)
);

-- Runner-card avatar: the paper-mâché puppet portrait generated once from the athlete's Strava
-- photo (Gemini / Nano Banana). Stored as a data URL (or external URL) and reused on every card.
-- One generation per user; regenerating overwrites.
CREATE TABLE IF NOT EXISTS avatars (
  user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  image_data text NOT NULL,                    -- data:image/png;base64,… or an https URL
  source     text NOT NULL DEFAULT 'gemini',
  created_at timestamptz NOT NULL DEFAULT now()
);
