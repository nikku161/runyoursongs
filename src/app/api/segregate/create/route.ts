import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/session";
import { userExists } from "@/lib/db";
import { getValidSpotifyToken } from "@/lib/providerTokens";
import { runWithEngineAuth } from "@/engine/authContext";
import { createOrUpdatePlaylist, createPlaylist, addTracksToPlaylist } from "@/spotify/playlist";
import { appSpotifyUserId } from "@/lib/env";
import { appCreateAllowed, recordAppCreate } from "@/lib/usage";
import { recordAppPlaylist } from "@/lib/appPlaylists";
import { logError } from "@/lib/log";

export const runtime = "nodejs";
export const maxDuration = 60;

interface Group {
  label: string;
  trackIds: string[];
}

function isAllowlist403(detail: string): boolean {
  return /\b403\b/.test(detail) && /not registered|Developer Dashboard/i.test(detail);
}

/**
 * Option 2 → turn the segregated buckets into real playlists.
 *  - Connected visitor → created privately in THEIR account (idempotent by name).
 *  - Anyone else → created as PUBLIC playlists in the app's own Spotify account
 *    (APP_SPOTIFY_USER_ID) for them to Save (♥) into their library. Globally rate-limited so
 *    that account can't be flooded. If neither is available, 400 (client keeps Copy-links).
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { name?: string; groups?: Group[] };
  const name = (body.name ?? "").trim().slice(0, 80);
  const groups = (body.groups ?? []).filter(
    (g) => g && typeof g.label === "string" && Array.isArray(g.trackIds) && g.trackIds.length > 0,
  );
  if (!name) return NextResponse.json({ error: "missing_name" }, { status: 400 });
  if (groups.length === 0) return NextResponse.json({ error: "no_tracks" }, { status: 400 });

  // Prefer the visitor's own account when they're connected to Spotify.
  const session = await getSession();
  let userToken: string | null = null;
  if (session.userId && (await userExists(session.userId))) {
    try {
      userToken = await getValidSpotifyToken(session.userId);
    } catch {
      userToken = null;
    }
  }

  if (userToken) {
    try {
      const created = await runWithEngineAuth({ spotifyToken: userToken }, async () => {
        const out: { label: string; url: string }[] = [];
        for (const g of groups) {
          const { playlist } = await createOrUpdatePlaylist(
            `${name} — ${g.label}`,
            `Cadence-matched ${g.label.toLowerCase()} picks, sorted by RunYourSongs.`,
            g.trackIds.slice(0, 500),
          );
          out.push({ label: g.label, url: playlist.url });
        }
        return out;
      });
      return NextResponse.json({ created, mode: "user" });
    } catch (e) {
      logError("api/segregate/create", e, { at: "user" });
      const detail = e instanceof Error ? e.message : String(e);
      if (isAllowlist403(detail)) {
        return NextResponse.json({ error: "spotify_not_allowlisted", detail }, { status: 403 });
      }
      return NextResponse.json({ error: "create_failed", detail }, { status: 502 });
    }
  }

  // Anonymous / not-connected → create PUBLIC playlists in the app's service account.
  const appUserId = appSpotifyUserId();
  if (!appUserId) return NextResponse.json({ error: "create_unavailable" }, { status: 400 });
  if (!(await appCreateAllowed())) {
    return NextResponse.json(
      {
        error: "rate_limited",
        message: "Hit today's playlist-creation limit — try again tomorrow, or use Copy links.",
      },
      { status: 429 },
    );
  }
  let appToken: string;
  try {
    appToken = await getValidSpotifyToken(appUserId);
  } catch {
    return NextResponse.json({ error: "app_account_unavailable" }, { status: 502 });
  }

  try {
    const created = await runWithEngineAuth({ spotifyToken: appToken }, async () => {
      const out: { label: string; url: string }[] = [];
      for (const g of groups) {
        // Create-only (not find-or-update): the service account's library grows, so we must not
        // paginate it looking for a same-named playlist on every request.
        const pl = await createPlaylist(
          `${name} — ${g.label} · RunYourSongs`,
          `Cadence-matched ${g.label.toLowerCase()} picks. Made with RunYourSongs — tap Save to add it to your library.`,
          true, // public, so the visitor can open and follow it
        );
        await addTracksToPlaylist(pl.id, g.trackIds.slice(0, 500));
        await recordAppPlaylist(pl.id); // so the prune cron can expire it later
        out.push({ label: g.label, url: pl.url });
      }
      return out;
    });
    await recordAppCreate();
    return NextResponse.json({ created, mode: "app" });
  } catch (e) {
    logError("api/segregate/create", e, { at: "app" });
    const detail = e instanceof Error ? e.message : String(e);
    if (isAllowlist403(detail)) {
      return NextResponse.json({ error: "spotify_not_allowlisted", detail }, { status: 403 });
    }
    return NextResponse.json({ error: "create_failed", detail }, { status: 502 });
  }
}
