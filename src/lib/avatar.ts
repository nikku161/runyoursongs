/**
 * Storage for the generated runner-card avatar (the paper-mâché puppet portrait). One row per
 * user; the value is a data URL or an https URL. All reads/writes are fault-tolerant so a missing
 * table (not yet migrated) degrades to "no avatar" rather than throwing — the card falls back to
 * the Strava photo.
 */
import { getSql } from "./db";

export async function getAvatar(userId: string): Promise<string | null> {
  try {
    const sql = getSql();
    const rows = await sql`SELECT image_data FROM avatars WHERE user_id = ${userId} LIMIT 1`;
    return rows.length ? (rows[0].image_data as string) : null;
  } catch {
    return null;
  }
}

export async function saveAvatar(userId: string, imageData: string, source = "gemini"): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO avatars (user_id, image_data, source, created_at)
    VALUES (${userId}, ${imageData}, ${source}, now())
    ON CONFLICT (user_id) DO UPDATE SET
      image_data = EXCLUDED.image_data,
      source     = EXCLUDED.source,
      created_at = now()
  `;
}
