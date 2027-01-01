/**
 * GetSongBPM — optional fallback, needs a free API key (https://getsongbpm.com/api).
 * Searched by title+artist, so results are fuzzier than ReccoBeats' exact ID match.
 */
import { config } from "../config.ts";

interface SearchResult {
  song_title: string;
  tempo: string;
  artist: { name: string };
}

export function getSongBpmEnabled(): boolean {
  return Boolean(config.getSongBpmApiKey);
}

export async function getSongBpm(title: string, artist: string): Promise<number | null> {
  if (!config.getSongBpmApiKey) return null;
  const lookup = encodeURIComponent(`song:${title} artist:${artist}`);
  const url = `https://api.getsong.co/search/?api_key=${config.getSongBpmApiKey}&type=both&lookup=${lookup}`;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = (await res.json()) as { search: SearchResult[] | { error: string } };
    if (!Array.isArray(json.search) || json.search.length === 0) return null;
    const bpm = Number(json.search[0].tempo);
    return Number.isFinite(bpm) && bpm > 0 ? bpm : null;
  } catch {
    return null;
  }
}
