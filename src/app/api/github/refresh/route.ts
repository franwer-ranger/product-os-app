import { requireApiSession } from "@/lib/auth/require-session";
import { getDb } from "@/lib/db/connection";
import { getConnectionStatus, getDiagnostics } from "@/lib/db/repository";
import { MissingEnvError } from "@/lib/env";
import { instanceGitHubClient } from "@/lib/github/factory";
import { refreshInstanceIndex } from "@/lib/vault/refresh";

/** Re-reads the configured revision and rebuilds the operational index. */
export async function POST(): Promise<Response> {
  const unauthorized = await requireApiSession();
  if (unauthorized) {
    return unauthorized;
  }

  try {
    const outcome = await refreshInstanceIndex(instanceGitHubClient);
    if (!outcome.ok) {
      return Response.json(
        { error: "No hay ninguna conexión configurada." },
        { status: 409 },
      );
    }

    const db = getDb();
    return Response.json({
      ok: outcome.result.ok,
      status: getConnectionStatus(db),
      documentCount: outcome.result.documentCount,
      diagnostics: getDiagnostics(db),
      refreshStatus: outcome.result.status,
    });
  } catch (error) {
    if (error instanceof MissingEnvError) {
      return Response.json(
        { error: "Configuración del servidor incompleta." },
        { status: 500 },
      );
    }
    return Response.json({ error: "Error inesperado." }, { status: 500 });
  }
}
