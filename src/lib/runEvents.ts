/**
 * Post-run share plumbing: map a Strava webhook's `owner_id` to our user, and track which new
 * runs have been turned into a share image. All reads/writes are individually fault-tolerant so
 * a missing table (not yet migrated) can never make the webhook fail its required fast 200.
 */
import { getSql } from "./db";

/** Our user id for a given Strava athlete id (from strava_tokens.athlete_id), or null. */
export async function getUserIdByAthleteId(athleteId: number): Promise<string | null> {
  try {
    const sql = getSql();
    const rows = await sql`SELECT user_id FROM strava_tokens WHERE athlete_id = ${athleteId} LIMIT 1`;
    return rows.length ? (rows[0].user_id as string) : null;
  } catch {
    return null;
  }
}

/** Record a newly-created run (idempotent per user+activity). */
export async function recordRunEvent(userId: string, activityId: number): Promise<void> {
  try {
    const sql = getSql();
    await sql`
      INSERT INTO run_events (user_id, activity_id)
      VALUES (${userId}, ${activityId})
      ON CONFLICT (user_id, activity_id) DO NOTHING
    `;
  } catch {
    /* table not migrated yet — the webhook must still 200 */
  }
}

/** Most recent still-unshared run for this user (drives the "new run!" nudge), or null. */
export async function latestUnsharedRun(userId: string): Promise<number | null> {
  try {
    const sql = getSql();
    const rows = await sql`
      SELECT activity_id FROM run_events
      WHERE user_id = ${userId} AND shared = false
      ORDER BY created_at DESC LIMIT 1
    `;
    return rows.length ? Number(rows[0].activity_id) : null;
  } catch {
    return null;
  }
}

/** Mark a run's share image as generated, so it stops showing as "new". */
export async function markRunShared(userId: string, activityId: number): Promise<void> {
  try {
    const sql = getSql();
    await sql`
      UPDATE run_events SET shared = true
      WHERE user_id = ${userId} AND activity_id = ${activityId}
    `;
  } catch {
    /* ignore */
  }
}
