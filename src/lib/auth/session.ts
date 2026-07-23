import { createHmac, timingSafeEqual } from "node:crypto";

import { getSessionSecret } from "@/lib/env";
import type { EnvLike } from "@/lib/sqlite";
import {
  DEFAULT_SESSION_TTL_SECONDS,
  SESSION_COOKIE,
} from "@/lib/auth/constants";

/**
 * Stateless signed session tokens for the single-user instance.
 *
 * A token is `base64url(payload).base64url(hmac)` where the payload carries
 * issue/expiry timestamps. There is no user id: the instance has one operator.
 * Verification is timing-safe and rejects expired or tampered tokens.
 */

export { SESSION_COOKIE, DEFAULT_SESSION_TTL_SECONDS };

interface SessionPayload {
  /** Issued-at, epoch seconds. */
  iat: number;
  /** Expiry, epoch seconds. */
  exp: number;
}

export function createSessionToken(
  env: EnvLike = process.env,
  now: number = Date.now(),
  ttlSeconds: number = DEFAULT_SESSION_TTL_SECONDS,
): string {
  const iat = Math.floor(now / 1000);
  const payload: SessionPayload = { iat, exp: iat + ttlSeconds };
  const encoded = encode(payload);
  const signature = sign(encoded, env);
  return `${encoded}.${signature}`;
}

export type SessionVerification =
  | { valid: true; payload: SessionPayload }
  | { valid: false; reason: "malformed" | "bad_signature" | "expired" };

export function verifySessionToken(
  token: string | undefined,
  env: EnvLike = process.env,
  now: number = Date.now(),
): SessionVerification {
  if (!token) {
    return { valid: false, reason: "malformed" };
  }
  const dot = token.lastIndexOf(".");
  if (dot <= 0) {
    return { valid: false, reason: "malformed" };
  }
  const encoded = token.slice(0, dot);
  const signature = token.slice(dot + 1);

  const expected = sign(encoded, env);
  if (!safeEqual(signature, expected)) {
    return { valid: false, reason: "bad_signature" };
  }

  let payload: SessionPayload;
  try {
    payload = decode(encoded);
  } catch {
    return { valid: false, reason: "malformed" };
  }

  if (
    typeof payload.exp !== "number" ||
    payload.exp * 1000 <= now
  ) {
    return { valid: false, reason: "expired" };
  }

  return { valid: true, payload };
}

function sign(encoded: string, env: EnvLike): string {
  return createHmac("sha256", getSessionSecret(env))
    .update(encoded)
    .digest("base64url");
}

function encode(payload: SessionPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decode(encoded: string): SessionPayload {
  const parsed = JSON.parse(
    Buffer.from(encoded, "base64url").toString("utf8"),
  ) as SessionPayload;
  return parsed;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}
