import { createHash, timingSafeEqual } from "node:crypto";

import { getInstancePassword } from "@/lib/env";
import type { EnvLike } from "@/lib/sqlite";

/**
 * Verifies a login attempt against the configured single-user instance
 * password. Both sides are hashed to a fixed-length digest before comparison so
 * the timing-safe check does not leak the password length.
 */
export function verifyPassword(
  attempt: string,
  env: EnvLike = process.env,
): boolean {
  const expected = digest(getInstancePassword(env));
  const provided = digest(attempt);
  return timingSafeEqual(expected, provided);
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}
