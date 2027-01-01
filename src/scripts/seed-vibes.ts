/**
 * Loads vibe-seed.tsv into the vibe cache. The seed ships with the repo so the
 * semantic layer works out of the box without an ANTHROPIC_API_KEY; anything not in
 * the seed gets classified on demand once a key is configured.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { VIBES, type Vibe } from "../vibe/types.ts";
import { putCachedVibe, cachedVibeCount } from "../vibe/vibeCache.ts";

const seedFile = path.resolve(import.meta.dirname, "..", "..", "vibe-seed.tsv");
const lines = readFileSync(seedFile, "utf8").split("\n").filter(Boolean);

let loaded = 0;
let skipped = 0;
for (const line of lines) {
  const [id, vibe, worthiness] = line.split("\t");
  if (!id || !vibe || !(VIBES as readonly string[]).includes(vibe)) {
    skipped++;
    continue;
  }
  putCachedVibe(id, { vibe: vibe as Vibe, runWorthiness: Number(worthiness) });
  loaded++;
}

console.log(`Seeded ${loaded} vibes (${skipped} skipped). Cache now holds ${cachedVibeCount()}.`);
