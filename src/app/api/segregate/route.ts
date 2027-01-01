import { NextRequest, NextResponse } from "next/server";
import { readPublicPlaylist } from "@/lib/publicPlaylist";
import { reccoBeatsFeatures } from "@/bpm/reccobeats";
import { DEFAULT_RUN_TYPES, bpmMatchesCadence } from "@/engine/runTypes";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Option 2 — segregate a public playlist, no login, no Spotify keys.
 * POST { playlistUrl } → reads the playlist via the keyless embed, resolves BPM via
 * ReccoBeats (keyless), and buckets tracks into run types by cadence fit.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { playlistUrl?: string };
  if (!body.playlistUrl?.trim()) {
    return NextResponse.json({ error: "missing_playlist" }, { status: 400 });
  }

  let playlist;
  try {
    playlist = await readPublicPlaylist(body.playlistUrl.trim());
  } catch (e) {
    return NextResponse.json(
      { error: "read_failed", detail: e instanceof Error ? e.message : String(e) },
      { status: 422 },
    );
  }

  let features;
  try {
    features = await reccoBeatsFeatures(playlist.tracks.map((t) => t.id));
  } catch {
    return NextResponse.json(
      { error: "bpm_failed", detail: "Couldn't fetch song tempos right now — please try again in a moment." },
      { status: 502 },
    );
  }

  const withBpm = playlist.tracks.map((t) => ({
    ...t,
    bpm: features.get(t.id)?.bpm ?? null,
  }));

  // A track can fit more than one run type (half/double-time), so it may appear in
  // several buckets — that's the honest "which runs is this good for" answer.
  const groups = DEFAULT_RUN_TYPES.map((rt) => ({
    key: rt.key,
    label: rt.label,
    cadenceMin: rt.cadenceMin,
    cadenceMax: rt.cadenceMax,
    tracks: withBpm
      .filter((t) => t.bpm !== null && bpmMatchesCadence(t.bpm, rt.cadenceMin, rt.cadenceMax))
      .map((t) => ({ id: t.id, name: t.name, artist: t.artist, bpm: Math.round(t.bpm!) })),
  }));

  return NextResponse.json({
    name: playlist.name,
    total: playlist.tracks.length,
    resolved: features.size,
    groups,
  });
}
