/**
 * Seed the shared Postgres caches so day one starts warm.
 *   npm run seed-caches            # seed vibe-seed.tsv (+ bpm-cache.sqlite if present)
 *   npm run seed-caches -- --dry   # parse only, no DB writes (works with no DATABASE_URL)
 *
 * Vibes ship in the repo (vibe-seed.tsv, 304 rows) so the semantic layer works with no
 * ANTHROPIC key. BPM + genre/tags come from the CLI's local bpm-cache.sqlite when it's
 * present — that file is gitignored, so on a fresh clone only the vibes seed.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { VIBES } from "../vibe/types";

const envPath = path.resolve(process.cwd(), ".env");
if (existsSync(envPath)) process.loadEnvFile(envPath);

const dryRun = process.argv.includes("--dry") || process.argv.includes("--dry-run");
const now = Date.now();

// ── Parse vibe-seed.tsv: <id>\t<vibe>\t<worthiness>\t<name — artist> ──
const seedFile = path.resolve(process.cwd(), "vibe-seed.tsv");
const vibeRows: { id: string; vibe: string; worth: number }[] = [];
let vibeSkipped = 0;
if (existsSync(seedFile)) {
  for (const line of readFileSync(seedFile, "utf8").split("\n").filter(Boolean)) {
    const [id, vibe, worthiness] = line.split("\t");
    if (!id || !vibe || !(VIBES as readonly string[]).includes(vibe)) {
      vibeSkipped++;
      continue;
    }
    vibeRows.push({ id, vibe, worth: Number(worthiness) });
  }
  console.log(`Parsed vibe-seed.tsv: ${vibeRows.length} valid, ${vibeSkipped} skipped.`);
} else {
  console.log("vibe-seed.tsv not found — skipping vibe seed.");
}

// ── Read the CLI's SQLite caches if present (gitignored; absent on fresh clones) ──
const sqliteFile = path.resolve(process.cwd(), "bpm-cache.sqlite");
interface BpmSqliteRow {
  spotify_id: string;
  bpm: number | null;
  source: string | null;
  energy: number | null;
  valence: number | null;
  danceability: number | null;
  acousticness: number | null;
  speechiness: number | null;
}
interface TagSqliteRow {
  cache_key: string;
  genre: string | null;
  mood_tags: string | null;
}
let bpmRows: BpmSqliteRow[] = [];
let tagRows: TagSqliteRow[] = [];
if (existsSync(sqliteFile)) {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(sqliteFile);
  bpmRows = db
    .prepare(
      "SELECT spotify_id, bpm, source, energy, valence, danceability, acousticness, speechiness FROM bpm_cache",
    )
    .all() as unknown as BpmSqliteRow[];
  tagRows = db.prepare("SELECT cache_key, genre, mood_tags FROM tag_cache").all() as unknown as TagSqliteRow[];
  db.close();
  console.log(`Read bpm-cache.sqlite: ${bpmRows.length} bpm rows, ${tagRows.length} tag rows.`);
} else {
  console.log("bpm-cache.sqlite not found — only vibes will seed (fine on a fresh clone).");
}

if (dryRun) {
  console.log("\n--dry: parsed only, no DB writes.");
  process.exit(0);
}

const url = process.env.DATABASE_URL;
if (!url) {
  console.log("\nDATABASE_URL not set — nothing written (run with --dry to silence this, or set it to seed).");
  process.exit(0);
}
const sql = neon(url);

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function seedVibes(db: NeonQueryFunction<false, false>): Promise<number> {
  let n = 0;
  for (const batch of chunk(vibeRows, 500)) {
    await db`
      INSERT INTO vibe_cache (spotify_id, vibe, run_worthiness, resolved_at)
      SELECT id, vibe, worth, ${now}
      FROM unnest(${batch.map((r) => r.id)}::text[], ${batch.map((r) => r.vibe)}::text[], ${batch.map((r) => r.worth)}::float8[])
        AS u(id, vibe, worth)
      ON CONFLICT (spotify_id) DO UPDATE SET
        vibe = EXCLUDED.vibe, run_worthiness = EXCLUDED.run_worthiness, resolved_at = EXCLUDED.resolved_at
    `;
    n += batch.length;
  }
  return n;
}

async function seedBpm(db: NeonQueryFunction<false, false>): Promise<number> {
  let n = 0;
  for (const b of chunk(bpmRows, 500)) {
    await db`
      INSERT INTO bpm_cache
        (spotify_id, bpm, source, energy, valence, danceability, acousticness, speechiness, resolved_at)
      SELECT id, bpm, src, e, v, d, a, s, ${now}
      FROM unnest(
        ${b.map((r) => r.spotify_id)}::text[], ${b.map((r) => r.bpm)}::float8[], ${b.map((r) => r.source)}::text[],
        ${b.map((r) => r.energy)}::float8[], ${b.map((r) => r.valence)}::float8[], ${b.map((r) => r.danceability)}::float8[],
        ${b.map((r) => r.acousticness)}::float8[], ${b.map((r) => r.speechiness)}::float8[]
      ) AS u(id, bpm, src, e, v, d, a, s)
      ON CONFLICT (spotify_id) DO UPDATE SET
        bpm = EXCLUDED.bpm, source = EXCLUDED.source, energy = EXCLUDED.energy, valence = EXCLUDED.valence,
        danceability = EXCLUDED.danceability, acousticness = EXCLUDED.acousticness,
        speechiness = EXCLUDED.speechiness, resolved_at = EXCLUDED.resolved_at
    `;
    n += b.length;
  }
  return n;
}

async function seedTags(db: NeonQueryFunction<false, false>): Promise<number> {
  let n = 0;
  for (const t of chunk(tagRows, 500)) {
    await db`
      INSERT INTO tag_cache (cache_key, genre, mood_tags, resolved_at)
      SELECT k, g, m, ${now}
      FROM unnest(${t.map((r) => r.cache_key)}::text[], ${t.map((r) => r.genre)}::text[], ${t.map((r) => r.mood_tags)}::text[])
        AS u(k, g, m)
      ON CONFLICT (cache_key) DO UPDATE SET
        genre = EXCLUDED.genre, mood_tags = EXCLUDED.mood_tags, resolved_at = EXCLUDED.resolved_at
    `;
    n += t.length;
  }
  return n;
}

const seededVibes = await seedVibes(sql);
const seededBpm = await seedBpm(sql);
const seededTags = await seedTags(sql);

console.log(
  `\nSeeded Postgres — vibes: ${seededVibes}, bpm: ${seededBpm}, tags: ${seededTags}.`,
);
