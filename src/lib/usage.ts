/**
 * P4 guardrails, DB-backed (usage_daily). Two levers:
 *   - per-user generate rate limit (stops a loop or abuse)
 *   - global Claude spend cap (worst case is *known*, not open-ended)
 *
 * Must be in Postgres, not memory: Vercel functions are stateless between invocations,
 * so an in-memory counter would silently reset on every cold start.
 */
import { getSql } from "./db";

const MAX_GENERATES_PER_DAY = 20;
const MIN_GENERATE_INTERVAL_MS = 10_000;

/** Rough Haiku cost per 40-track classify batch — deliberately over-estimated for safety. */
const BATCH_COST_USD = 0.01;
function dailyClassifyBudgetUsd(): number {
  return Number(process.env.DAILY_CLASSIFY_BUDGET_USD ?? "2");
}

export interface RateLimit {
  ok: boolean;
  reason?: "daily" | "cooldown";
  retryAfterSec?: number;
}

/** Per-user generate gate: ≤20/day and ≥10s apart. */
export async function checkGenerateAllowed(userId: string): Promise<RateLimit> {
  const sql = getSql();
  const rows = (await sql`
    SELECT generate_calls, last_generate_at FROM usage_daily
    WHERE scope = ${userId} AND day = current_date
  `) as { generate_calls: number; last_generate_at: string | number | null }[];
  const r = rows[0];
  if (!r) return { ok: true };

  if (r.generate_calls >= MAX_GENERATES_PER_DAY) return { ok: false, reason: "daily" };
  if (r.last_generate_at != null) {
    const elapsed = Date.now() - Number(r.last_generate_at);
    if (elapsed < MIN_GENERATE_INTERVAL_MS) {
      return { ok: false, reason: "cooldown", retryAfterSec: Math.ceil((MIN_GENERATE_INTERVAL_MS - elapsed) / 1000) };
    }
  }
  return { ok: true };
}

export async function recordGenerate(userId: string): Promise<void> {
  const sql = getSql();
  const now = Date.now();
  await sql`
    INSERT INTO usage_daily (scope, day, generate_calls, last_generate_at)
    VALUES (${userId}, current_date, 1, ${now})
    ON CONFLICT (scope, day) DO UPDATE SET
      generate_calls = usage_daily.generate_calls + 1,
      last_generate_at = ${now}
  `;
}

/** True while today's Claude spend is under the global cap. */
export async function classifyAllowed(): Promise<boolean> {
  const sql = getSql();
  const rows = (await sql`
    SELECT classify_calls FROM usage_daily WHERE scope = 'global' AND day = current_date
  `) as { classify_calls: number }[];
  const calls = rows[0] ? Number(rows[0].classify_calls) : 0;
  return calls * BATCH_COST_USD < dailyClassifyBudgetUsd();
}

export async function recordClassifyCalls(batches: number): Promise<void> {
  if (batches <= 0) return;
  const sql = getSql();
  await sql`
    INSERT INTO usage_daily (scope, day, classify_calls)
    VALUES ('global', current_date, ${batches})
    ON CONFLICT (scope, day) DO UPDATE SET classify_calls = usage_daily.classify_calls + ${batches}
  `;
}

/**
 * Global daily cap on option-2 playlists created in the APP's own Spotify account (for anonymous
 * visitors). Without it, that one account could accumulate unlimited public playlists. Counted in
 * usage_daily under a dedicated scope. Default 60/day; override with APP_CREATE_DAILY_CAP.
 */
function maxAppCreatesPerDay(): number {
  return Number(process.env.APP_CREATE_DAILY_CAP ?? "60");
}

export async function appCreateAllowed(): Promise<boolean> {
  const sql = getSql();
  const rows = (await sql`
    SELECT generate_calls FROM usage_daily WHERE scope = 'app_create' AND day = current_date
  `) as { generate_calls: number }[];
  const n = rows[0] ? Number(rows[0].generate_calls) : 0;
  return n < maxAppCreatesPerDay();
}

export async function recordAppCreate(): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO usage_daily (scope, day, generate_calls)
    VALUES ('app_create', current_date, 1)
    ON CONFLICT (scope, day) DO UPDATE SET generate_calls = usage_daily.generate_calls + 1
  `;
}
