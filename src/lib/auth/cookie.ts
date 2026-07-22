import { isProduction } from "@/lib/env";
import type { EnvLike } from "@/lib/sqlite";
import {
  DEFAULT_SESSION_TTL_SECONDS,
  SESSION_COOKIE,
} from "@/lib/auth/session";

/**
 * Cookie options shared by the login and logout route handlers. `Secure` is
 * enabled in production; `HttpOnly` and `SameSite=Lax` apply everywhere so the
 * session token is never exposed to client-side scripts.
 */

export interface SessionCookieOptions {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  maxAge: number;
}

export function sessionCookieOptions(
  env: EnvLike = process.env,
  maxAge: number = DEFAULT_SESSION_TTL_SECONDS,
): SessionCookieOptions {
  return {
    httpOnly: true,
    secure: isProduction(env),
    sameSite: "lax",
    path: "/",
    maxAge,
  };
}

export function expiredSessionCookieOptions(
  env: EnvLike = process.env,
): SessionCookieOptions {
  return sessionCookieOptions(env, 0);
}

export { SESSION_COOKIE };
