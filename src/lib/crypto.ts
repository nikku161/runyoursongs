/**
 * Token encryption at rest — AES-256-GCM, key from TOKEN_ENCRYPTION_KEY.
 * No new dependency; Node's built-in crypto only (WEBAPP.md decision).
 *
 * Stored format is a single base64 string of: iv(12) || authTag(16) || ciphertext.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "./env";

const IV_LEN = 12; // 96-bit nonce, the GCM standard
const TAG_LEN = 16;

/** Decode the configured key to exactly 32 bytes (accepts base64 or hex). */
function keyBuffer(): Buffer {
  const raw = env.tokenEncryptionKey();
  const b64 = Buffer.from(raw, "base64");
  if (b64.length === 32) return b64;
  const hex = Buffer.from(raw, "hex");
  if (hex.length === 32) return hex;
  throw new Error(
    "TOKEN_ENCRYPTION_KEY must decode to 32 bytes (base64 or hex). " +
      'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"',
  );
}

export function encrypt(plaintext: string): string {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv("aes-256-gcm", keyBuffer(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64");
}

export function decrypt(payload: string): string {
  const buf = Buffer.from(payload, "base64");
  const iv = buf.subarray(0, IV_LEN);
  const tag = buf.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const enc = buf.subarray(IV_LEN + TAG_LEN);
  const decipher = createDecipheriv("aes-256-gcm", keyBuffer(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}
