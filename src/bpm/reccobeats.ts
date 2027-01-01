/**
 * ReccoBeats — free, no auth, accepts Spotify track IDs directly.
 * GET https://api.reccobeats.com/v1/audio-features?ids=<comma-separated spotify ids>
 * Response items carry the Spotify id inside `href` (open.spotify.com/track/<id>).
 */

const BATCH_SIZE = 40;

interface ReccoFeatures {
  href: string;
  tempo: number;
  energy: number;
  valence: number;
  danceability: number;
  acousticness: number;
  speechiness: number;
}

export interface AudioFeatures {
  bpm: number;
  /** 0-1 intensity/power (Spotify-schema "energy"). */
  energy: number;
  /** 0-1 musical positivity — low = sad/somber, high = cheerful (Spotify-schema "valence"). */
  valence: number;
  /** 0-1 rhythmic steadiness/danceability — a low-BPM ballad can still be "energetic" but rarely danceable. */
  danceability: number;
  /** 0-1 how unplugged/mellow the production is — the strongest signal for catching a wrongly-matched ballad. */
  acousticness: number;
  /** 0-1 spoken-word content — near 1 means podcast/spoken-word rather than a song. */
  speechiness: number;
}

function spotifyIdFromHref(href: string): string | null {
  const m = /open\.spotify\.com\/track\/([A-Za-z0-9]+)/.exec(href);
  return m ? m[1] : null;
}

/** Resolves BPM + mood features for a set of Spotify track IDs. Missing tracks are absent from the result. */
export async function reccoBeatsFeatures(spotifyIds: string[]): Promise<Map<string, AudioFeatures>> {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const result = new Map<string, AudioFeatures>();
  for (let i = 0; i < spotifyIds.length; i += BATCH_SIZE) {
    const batch = spotifyIds.slice(i, i + BATCH_SIZE);
    const url = `https://api.reccobeats.com/v1/audio-features?ids=${batch.join(",")}`;

    // Fetch this batch, retrying a rate-limit at most 3x so a sustained 429 can't hang the request.
    let res: Awaited<ReturnType<typeof fetch>> | null = null;
    for (let attempt = 0; attempt <= 3; attempt++) {
      res = await fetch(url);
      if (res.status !== 429) break;
      if (attempt === 3) {
        console.warn(`ReccoBeats still rate-limited after retries; skipping ${batch.length} tracks`);
        res = null;
      } else {
        await sleep(3000);
      }
    }
    if (!res) continue;
    if (!res.ok) {
      console.warn(`ReccoBeats batch failed (${res.status}); skipping ${batch.length} tracks`);
      continue;
    }

    let json: { content?: ReccoFeatures[] };
    try {
      json = (await res.json()) as { content?: ReccoFeatures[] };
    } catch {
      continue; // malformed body — skip this batch rather than throw
    }
    for (const item of Array.isArray(json.content) ? json.content : []) {
      const id = spotifyIdFromHref(item.href);
      if (id && item.tempo > 0) {
        result.set(id, {
          bpm: item.tempo,
          energy: item.energy,
          valence: item.valence,
          danceability: item.danceability,
          acousticness: item.acousticness,
          speechiness: item.speechiness,
        });
      }
    }
    // Be polite to a free API.
    await sleep(250);
  }
  return result;
}
