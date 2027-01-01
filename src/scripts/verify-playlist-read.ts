/**
 * Verifies option 2's KEYLESS public-playlist read — the same embed parse that
 * /api/segregate uses (src/lib/publicPlaylist.ts). No Spotify keys, no login, no DB.
 *
 *   npm run verify:playlist-read -- "https://open.spotify.com/playlist/<public id>"
 */
import { readPublicPlaylist } from "../lib/publicPlaylist.ts";

const arg = process.argv[2];
if (!arg) {
  console.error('Usage: npm run verify:playlist-read -- "<public Spotify playlist URL or id>"');
  process.exit(1);
}

try {
  const pl = await readPublicPlaylist(arg);
  console.log(`✓ Read "${pl.name}" — ${pl.tracks.length} tracks, keyless (no login, no client secret).`);
  for (const t of pl.tracks.slice(0, 6)) {
    console.log(`  - ${t.name} — ${t.artist}  [${t.id}]`);
  }
  console.log("\n✅ Option 2's keyless read works.");
} catch (e) {
  console.error(`⚠️  Read failed: ${e instanceof Error ? e.message : String(e)}`);
  console.error("Make sure the playlist link is public.");
  process.exit(1);
}
