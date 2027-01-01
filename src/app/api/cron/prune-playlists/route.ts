import { NextRequest, NextResponse } from "next/server";
import { getValidSpotifyToken } from "@/lib/providerTokens";
import { runWithEngineAuth } from "@/engine/authContext";
import { deletePlaylist } from "@/spotify/playlist";
import { appSpotifyUserId } from "@/lib/env";
import { expiredAppPlaylistIds, forgetAppPlaylists } from "@/lib/appPlaylists";
import { logError } from "@/lib/log";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Auto-expiry for the app-account public playlists (option 2). Deletes (unfollows) ones older than
 * PRUNE_AFTER_DAYS and forgets their rows. Driven by a Vercel Cron (see vercel.json); gated by
 * CRON_SECRET so only the scheduler can trigger it.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "cron_not_configured" }, { status: 503 });
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const appUserId = appSpotifyUserId();
  if (!appUserId) return NextResponse.json({ pruned: 0, note: "app account not configured" });

  const days = Number(process.env.PRUNE_AFTER_DAYS ?? "90");
  const ids = await expiredAppPlaylistIds(days).catch((e) => {
    logError("cron/prune", e, { at: "query" });
    return [] as string[];
  });
  if (ids.length === 0) return NextResponse.json({ pruned: 0 });

  let token: string;
  try {
    token = await getValidSpotifyToken(appUserId);
  } catch {
    return NextResponse.json({ error: "app_account_unavailable" }, { status: 502 });
  }

  let deleted = 0;
  await runWithEngineAuth({ spotifyToken: token }, async () => {
    for (const id of ids) {
      try {
        await deletePlaylist(id); // unfollow = removes it from the account's library
        deleted++;
      } catch (e) {
        logError("cron/prune", e, { id }); // already-gone or transient; forgotten below either way
      }
    }
  });
  // Forget every attempted id: they're past retention, so we shouldn't keep re-trying them daily.
  await forgetAppPlaylists(ids);
  return NextResponse.json({ pruned: deleted, attempted: ids.length });
}
