import crypto from "crypto";

/**
 * Server-only AES-256-GCM encryption for secrets at rest (API keys, GitHub
 * tokens). Never import this file into a Client Component.
 *
 * VAULT_ENCRYPTION_KEY must be a 32-byte key, base64-encoded.
 * Generate one with: openssl rand -base64 32
 */

function getKey(): Buffer {
  const b64 = process.env.VAULT_ENCRYPTION_KEY;
  if (!b64) {
    throw new Error(
      "VAULT_ENCRYPTION_KEY is not set. Generate one with `openssl rand -base64 32` and add it to your .env.local / Vercel env vars."
    );
  }
  const key = Buffer.from(b64, "base64");
  if (key.length !== 32) {
    throw new Error(
      `VAULT_ENCRYPTION_KEY must decode to exactly 32 bytes, got ${key.length}. Regenerate with \`openssl rand -base64 32\`.`
    );
  }
  return key;
}

export interface EncryptedPayload {
  ciphertext: string; // base64
  iv: string; // base64
}

/**
 * Encrypts a plaintext secret. Returns ciphertext + iv, both base64.
 * The auth tag is appended to the ciphertext (standard GCM practice).
 */
export function encryptSecret(plaintext: string): EncryptedPayload {
  const key = getKey();
  const iv = crypto.randomBytes(12); // 96-bit IV, recommended for GCM
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);

  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  // Store ciphertext + authTag together so decrypt only needs one field + iv
  const combined = Buffer.concat([encrypted, authTag]);

  return {
    ciphertext: combined.toString("base64"),
    iv: iv.toString("base64"),
  };
}

/**
 * Decrypts a secret previously encrypted with encryptSecret.
 * Throws if the auth tag doesn't match (tampered or wrong key).
 */
export function decryptSecret(payload: EncryptedPayload): string {
  const key = getKey();
  const iv = Buffer.from(payload.iv, "base64");
  const combined = Buffer.from(payload.ciphertext, "base64");

  const authTag = combined.subarray(combined.length - 16);
  const encrypted = combined.subarray(0, combined.length - 16);

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);

  return decrypted.toString("utf8");
}

/**
 * Masks a secret for display, e.g. "AIzaSyAbc...xyz9" -> "AIza••••••••xyz9"
 */
export function maskSecret(secret: string): string {
  if (secret.length <= 8) return "•".repeat(secret.length);
  const start = secret.slice(0, 4);
  const end = secret.slice(-4);
  return `${start}${"•".repeat(Math.min(secret.length - 8, 12))}${end}`;
}
