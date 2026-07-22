import { cookies } from "next/headers";

import { verifyPassword } from "@/lib/auth/password";
import { createSessionToken, SESSION_COOKIE } from "@/lib/auth/session";
import { sessionCookieOptions } from "@/lib/auth/cookie";
import { MissingEnvError } from "@/lib/env";

export async function POST(request: Request): Promise<Response> {
  let password: unknown;
  try {
    const body = (await request.json()) as { password?: unknown };
    password = body.password;
  } catch {
    return Response.json({ error: "Petición inválida." }, { status: 400 });
  }

  if (typeof password !== "string" || password.length === 0) {
    return Response.json({ error: "Introduce la contraseña." }, { status: 400 });
  }

  try {
    if (!verifyPassword(password)) {
      return Response.json({ error: "Contraseña incorrecta." }, { status: 401 });
    }
    const store = await cookies();
    store.set(SESSION_COOKIE, createSessionToken(), sessionCookieOptions());
    return Response.json({ ok: true });
  } catch (error) {
    return configError(error);
  }
}

export function configError(error: unknown): Response {
  if (error instanceof MissingEnvError) {
    return Response.json(
      { error: "Configuración del servidor incompleta." },
      { status: 500 },
    );
  }
  throw error;
}
