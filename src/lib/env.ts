import type { EnvLike } from "@/lib/sqlite";

/**
 * Server-side environment access with fail-fast validation.
 *
 * Secrets required to run the instance securely (session signing, PAT
 * encryption, the single-user password) are read lazily and validated at the
 * point of use. A missing or malformed key throws a clear error instead of
 * silently opening an unprotected GitHub surface.
 */

export class MissingEnvError extends Error {
  constructor(
    readonly key: string,
    detail: string,
  ) {
    super(`Falta o es inválida la variable de entorno ${key}: ${detail}`);
    this.name = "MissingEnvError";
  }
}

function readNonEmpty(env: EnvLike, key: string): string {
  const value = env[key]?.trim();
  if (!value) {
    throw new MissingEnvError(key, "no está definida");
  }
  return value;
}

/** Minimum length for the HMAC session secret, in characters. */
export const MIN_SESSION_SECRET_LENGTH = 32;

/** The single-user login password. */
export function getInstancePassword(env: EnvLike = process.env): string {
  return readNonEmpty(env, "INSTANCE_PASSWORD");
}

/** HMAC key used to sign the session cookie. */
export function getSessionSecret(env: EnvLike = process.env): string {
  const secret = readNonEmpty(env, "SESSION_SECRET");
  if (secret.length < MIN_SESSION_SECRET_LENGTH) {
    throw new MissingEnvError(
      "SESSION_SECRET",
      `debe tener al menos ${MIN_SESSION_SECRET_LENGTH} caracteres`,
    );
  }
  return secret;
}

/**
 * 32-byte key for AES-256-GCM, provided as base64 or hex. Returns the decoded
 * key material so callers never re-parse it.
 */
export function getEncryptionKey(env: EnvLike = process.env): Buffer {
  const raw = readNonEmpty(env, "ENCRYPTION_KEY");
  const key = decodeKeyMaterial(raw);
  if (key.length !== 32) {
    throw new MissingEnvError(
      "ENCRYPTION_KEY",
      "debe decodificar a 32 bytes (base64 o hex)",
    );
  }
  return key;
}

function decodeKeyMaterial(raw: string): Buffer {
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }
  return Buffer.from(raw, "base64");
}

export function isProduction(env: EnvLike = process.env): boolean {
  return env.NODE_ENV === "production";
}

/**
 * Validates every secret needed before serving protected surfaces. Intended to
 * run once when the app boots or before rendering a protected page so the
 * instance fails clearly and safely when misconfigured.
 */
export function assertServerSecrets(env: EnvLike = process.env): void {
  getInstancePassword(env);
  getSessionSecret(env);
  getEncryptionKey(env);
}
