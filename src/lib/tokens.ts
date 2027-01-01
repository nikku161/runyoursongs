/**
 * Encrypted storage + retrieval of provider OAuth tokens.
 * Access/refresh tokens are AES-256-GCM encrypted before they ever touch the DB.
 */
import { getSql } from "./db";
import { encrypt, decrypt } from "./crypto";

export interface OAuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // epoch ms
  scope?: string;
}

export async function saveSpotifyTokens(userId: string, t: OAuthTokens): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO spotify_tokens (user_id, access_token_enc, refresh_token_enc, expires_at, scope, updated_at)
    VALUES (${userId}, ${encrypt(t.accessToken)}, ${encrypt(t.refreshToken)}, ${t.expiresAt}, ${t.scope ?? null}, now())
    ON CONFLICT (user_id) DO UPDATE SET
      access_token_enc  = EXCLUDED.access_token_enc,
      refresh_token_enc = EXCLUDED.refresh_token_enc,
      expires_at        = EXCLUDED.expires_at,
      scope             = EXCLUDED.scope,
      updated_at        = now()
  `;
}

export async function saveStravaTokens(
  userId: string,
  t: OAuthTokens & { athleteId?: number },
): Promise<void> {
  const sql = getSql();
  await sql`
    INSERT INTO strava_tokens (user_id, access_token_enc, refresh_token_enc, expires_at, athlete_id, updated_at)
    VALUES (${userId}, ${encrypt(t.accessToken)}, ${encrypt(t.refreshToken)}, ${t.expiresAt}, ${t.athleteId ?? null}, now())
    ON CONFLICT (user_id) DO UPDATE SET
      access_token_enc  = EXCLUDED.access_token_enc,
      refresh_token_enc = EXCLUDED.refresh_token_enc,
      expires_at        = EXCLUDED.expires_at,
      athlete_id        = EXCLUDED.athlete_id,
      updated_at        = now()
  `;
}

export interface ConnectionStatus {
  spotify: boolean;
  strava: boolean;
}

/** Which providers this user has connected — drives the "connected ✓" UI. */
export async function getConnectionStatus(userId: string): Promise<ConnectionStatus> {
  const sql = getSql();
  const [sp, st] = await Promise.all([
    sql`SELECT 1 FROM spotify_tokens WHERE user_id = ${userId} LIMIT 1`,
    sql`SELECT 1 FROM strava_tokens  WHERE user_id = ${userId} LIMIT 1`,
  ]);
  return { spotify: sp.length > 0, strava: st.length > 0 };
}

// Re-exported for later phases (P2 will read tokens back out to call the APIs).
export { decrypt };
