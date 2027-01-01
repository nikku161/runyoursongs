/**
 * Apply src/lib/schema.sql to the Neon database in DATABASE_URL.
 * Run with:  npm run migrate
 *
 * Idempotent — every statement is CREATE TABLE IF NOT EXISTS.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { neon } from "@neondatabase/serverless";

// Same precedence Next uses, so `npm run migrate` sees the same DATABASE_URL the app does:
// a real environment variable wins, then .env.local, then .env. process.loadEnvFile never
// overwrites a key that is already set, so the first file to define one wins.
for (const name of [".env.local", ".env"]) {
  const envPath = path.resolve(process.cwd(), name);
  if (existsSync(envPath)) process.loadEnvFile(envPath);
}

const url = process.env.DATABASE_URL;
if (!url) {
  console.error(
    "DATABASE_URL is not set. Add it to .env.local (or .env) as your Neon connection string.",
  );
  process.exit(1);
}

const schemaPath = path.resolve(process.cwd(), "src/lib/schema.sql");
const schema = readFileSync(schemaPath, "utf8")
  // Strip full-line comments before splitting — a leading "--" line would
  // otherwise make an entire statement chunk look comment-only and get
  // dropped, even when real SQL follows it before the next ';'.
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n");

// Neon's HTTP driver runs one statement per call, so split on ';'.
const statements = schema
  .split(";")
  .map((s) => s.trim())
  .filter((s) => s.length > 0);

const sql = neon(url);

for (const stmt of statements) {
  const label = stmt.replace(/\s+/g, " ").slice(0, 60);
  process.stdout.write(`  → ${label}...\n`);
  await sql(stmt);
}

console.log(
  `\nMigration complete — ${statements.length} statement(s) applied.`,
);
