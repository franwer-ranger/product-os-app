import { cookies } from "next/headers";

import { expiredSessionCookieOptions, SESSION_COOKIE } from "@/lib/auth/cookie";

export async function POST(): Promise<Response> {
  const store = await cookies();
  store.set(SESSION_COOKIE, "", expiredSessionCookieOptions());
  return Response.json({ ok: true });
}
