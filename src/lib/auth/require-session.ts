import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth/session";

/**
 * Server-side session verification for the data layer. The proxy only performs
 * an optimistic cookie-presence check; these helpers do the real HMAC/expiry
 * verification in server components and route handlers.
 */

export async function hasValidSession(): Promise<boolean> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  return verifySessionToken(token).valid;
}

/** Redirects unauthenticated visitors to /login (for server components). */
export async function requireSession(): Promise<void> {
  if (!(await hasValidSession())) {
    redirect("/login");
  }
}

/** Returns a 401 JSON response when unauthenticated (for route handlers). */
export async function requireApiSession(): Promise<Response | null> {
  if (await hasValidSession()) {
    return null;
  }
  return Response.json(
    { error: "No autenticado" },
    { status: 401 },
  );
}
