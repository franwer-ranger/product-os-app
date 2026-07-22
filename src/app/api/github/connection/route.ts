import { requireApiSession } from "@/lib/auth/require-session";
import { encryptSecret } from "@/lib/crypto";
import { getDb } from "@/lib/db/connection";
import {
  getConnectionStatus,
  getDiagnostics,
  getDocuments,
} from "@/lib/db/repository";
import { MissingEnvError } from "@/lib/env";
import { instanceGitHubClient } from "@/lib/github/factory";
import { refreshIndex } from "@/lib/vault/refresh";
import {
  githubErrorResponse,
  isNonEmpty,
} from "@/app/api/github/validate/route";

/** Current connection status (never includes the PAT) plus index summary. */
export async function GET(): Promise<Response> {
  const unauthorized = await requireApiSession();
  if (unauthorized) {
    return unauthorized;
  }

  try {
    const db = getDb();
    const status = getConnectionStatus(db);
    if (!status) {
      return Response.json({ connected: false });
    }
    return Response.json({
      connected: true,
      status,
      documentCount: getDocuments(db).length,
      diagnostics: getDiagnostics(db),
    });
  } catch (error) {
    return configErrorResponse(error);
  }
}

/** Saves the connection (validating access first) and runs an initial index. */
export async function POST(request: Request): Promise<Response> {
  const unauthorized = await requireApiSession();
  if (unauthorized) {
    return unauthorized;
  }

  let owner: unknown;
  let repo: unknown;
  let branch: unknown;
  let token: unknown;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    owner = body.owner;
    repo = body.repo;
    branch = body.branch;
    token = body.token;
  } catch {
    return Response.json({ error: "Petición inválida." }, { status: 400 });
  }

  if (
    !isNonEmpty(owner) ||
    !isNonEmpty(repo) ||
    !isNonEmpty(branch) ||
    !isNonEmpty(token)
  ) {
    return Response.json(
      { error: "Indica owner, repo, rama y token." },
      { status: 400 },
    );
  }

  try {
    const client = instanceGitHubClient(token);
    // Validate access and that the chosen branch exists before persisting.
    await client.validateAccess(owner, repo);
    await client.getBranchHead(owner, repo, branch);

    const db = getDb();
    const candidateConnection = {
      owner,
      repo,
      branch,
      encryptedPat: encryptSecret(token),
    };

    const refresh = await refreshIndex({
      db,
      client,
      connection: candidateConnection,
      candidateConnection,
    });
    const status = getConnectionStatus(db);

    return Response.json({
      connected: status !== null,
      status,
      refresh: {
        ok: refresh.ok,
        revision: refresh.revision,
        documentCount: refresh.documentCount,
        diagnosticCount: refresh.diagnosticCount,
        status: refresh.status,
      },
    });
  } catch (error) {
    if (error instanceof MissingEnvError) {
      return configErrorResponse(error);
    }
    return githubErrorResponse(error);
  }
}

function configErrorResponse(error: unknown): Response {
  if (error instanceof MissingEnvError) {
    return Response.json(
      { error: "Configuración del servidor incompleta." },
      { status: 500 },
    );
  }
  return Response.json({ error: "Error inesperado." }, { status: 500 });
}
