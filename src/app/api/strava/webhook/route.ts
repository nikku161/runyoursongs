import { NextResponse } from "next/server";
import { getUserIdByAthleteId, recordRunEvent } from "@/lib/runEvents";
import { logError } from "@/lib/log";

export const runtime = "nodejs";

/**
 * Strava webhook (Push Subscriptions).
 *
 * GET  — the one-time subscription validation handshake: Strava calls with
 *        hub.mode=subscribe & hub.verify_token & hub.challenge; we echo the challenge back
 *        only if the token matches our STRAVA_VERIFY_TOKEN.
 * POST — activity/athlete events. We only act on a *new run* (object_type=activity,
 *        aspect_type=create): map owner_id → our user via strava_tokens.athlete_id and record
 *        it so the site can nudge "you just ran — make your story". Strava requires a 2xx within
 *        ~2s or it retries/disables the sub, so we do the minimum and ALWAYS 200 (even on error).
 */
export function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const verifyToken = process.env.STRAVA_VERIFY_TOKEN;
  if (
    q.get("hub.mode") === "subscribe" &&
    verifyToken &&
    q.get("hub.verify_token") === verifyToken
  ) {
    return NextResponse.json({ "hub.challenge": q.get("hub.challenge") });
  }
  return NextResponse.json({ error: "forbidden" }, { status: 403 });
}

interface StravaEvent {
  object_type?: string;
  aspect_type?: string;
  object_id?: number; // activity id
  owner_id?: number; // athlete id
}

export async function POST(req: Request) {
  try {
    const e = (await req.json()) as StravaEvent;
    if (e.object_type === "activity" && e.aspect_type === "create" && e.owner_id && e.object_id) {
      const userId = await getUserIdByAthleteId(e.owner_id);
      if (userId) await recordRunEvent(userId, e.object_id);
    }
  } catch (err) {
    logError("api/strava/webhook", err);
  }
  // Always acknowledge — Strava disables subscriptions that don't return 2xx quickly.
  return NextResponse.json({ ok: true });
}
