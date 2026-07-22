import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";

import { getEncryptionKey } from "@/lib/env";
import type { EnvLike } from "@/lib/sqlite";

/**
 * Authenticated encryption for secrets at rest (the GitHub PAT).
 *
 * Uses AES-256-GCM with a random 96-bit IV. The sealed payload packs
 * `iv:tag:ciphertext` as base64 segments so a stored value is self-describing
 * and tampering is detected on decrypt. The key never leaves the server and is
 * derived from ENCRYPTION_KEY.
 */

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const SEAL_VERSION = "v1";

/** Encrypts a UTF-8 secret. Returns a versioned, base64-packed string. */
export function encryptSecret(
  plaintext: string,
  env: EnvLike = process.env,
): string {
  const key = getEncryptionKey(env);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return [
    SEAL_VERSION,
    iv.toString("base64"),
    tag.toString("base64"),
    ciphertext.toString("base64"),
  ].join(":");
}

/** Decrypts a value produced by {@link encryptSecret}. Throws if tampered. */
export function decryptSecret(
  sealed: string,
  env: EnvLike = process.env,
): string {
  const parts = sealed.split(":");
  if (parts.length !== 4 || parts[0] !== SEAL_VERSION) {
    throw new Error("Formato de secreto cifrado no reconocido");
  }
  const [, ivB64, tagB64, ctB64] = parts;
  const key = getEncryptionKey(env);
  const decipher = createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(ivB64, "base64"),
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(ctB64, "base64")),
    decipher.final(),
  ]);
  return plaintext.toString("utf8");
}
