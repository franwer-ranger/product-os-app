import { requireApiSession } from "@/lib/auth/require-session";
import { getDb } from "@/lib/db/connection";
import { GitHubError } from "@/lib/github/client";
import {
  commitMarkdownFile,
  readRemoteFile,
} from "@/lib/github/write";
import { refreshIndex } from "@/lib/vault/refresh";
import {
  fieldsFromFrontmatter,
  getReadinessChecks,
  updateStoryDocument,
  updateStoryStatus,
  validateStoryDraft,
  WORKFLOW_STATUSES,
  type StoryDraft,
  type WorkflowStatus,
} from "@/lib/vault/story";
import {
  findStoryDocument,
  getConnectedVault,
} from "@/lib/vault/server";
import type {
  StoryWriteRequest,
  WriteConflictResponse,
  WriteErrorResponse,
  WriteSuccessResponse,
} from "@/lib/vault/ui-types";
import { buildStoryDetail } from "@/lib/vault/view";
import { parseFrontmatter } from "@/lib/vault/frontmatter";

interface RouteParams {
  params: Promise<{ project: string; storyId: string }>;
}

export async function GET(
  _request: Request,
  context: RouteParams,
): Promise<Response> {
  const unauthorized = await requireApiSession();
  if (unauthorized) {
    return unauthorized;
  }
  const { project, storyId } = await context.params;
  const vault = getConnectedVault();
  if (!vault?.connection.indexedRevision) {
    return Response.json({ message: "No hay un vault indexado." }, { status: 409 });
  }
  const document = findStoryDocument(vault.documents, project, storyId);
  if (!document) {
    return Response.json({ message: "Story no encontrada." }, { status: 404 });
  }

  try {
    const content = await vault.client.getBlob(
      vault.connection.owner,
      vault.connection.repo,
      document.blobSha,
    );
    return Response.json(
      buildStoryDetail(
        document,
        content,
        vault.connection.indexedRevision,
        vault.documents,
        vault.diagnostics,
      ),
    );
  } catch (error) {
    return githubWriteError(error);
  }
}

export async function PATCH(
  request: Request,
  context: RouteParams,
): Promise<Response> {
  const unauthorized = await requireApiSession();
  if (unauthorized) {
    return unauthorized;
  }
  const { project, storyId } = await context.params;
  const body = await readJson<StoryWriteRequest>(request);
  if (!body) {
    return errorResponse("invalid-request", "Petición inválida.", 400);
  }

  const vault = getConnectedVault();
  const revision = vault?.connection.indexedRevision;
  if (!vault || !revision) {
    return errorResponse("not-configured", "No hay un vault indexado.", 409);
  }
  const document = findStoryDocument(vault.documents, project, storyId);
  if (!document) {
    if (body.expectedPath) {
      return await staleIndexConflict(
        vault,
        body.expectedPath,
        body.expectedRevision,
        body.expectedBlobSha,
        await localCandidate(vault, body, project, storyId),
        "El archivo fue movido o borrado desde la revisión leída.",
      );
    }
    return errorResponse("not-found", "Story no encontrada.", 404);
  }
  if (
    !body.expectedRevision ||
    !body.expectedBlobSha ||
    body.expectedRevision !== revision ||
    body.expectedBlobSha !== document.blobSha
  ) {
    return await staleIndexConflict(
      vault,
      document.path,
      body.expectedRevision,
      body.expectedBlobSha,
      await localCandidate(vault, body, project, storyId),
    );
  }

  let original: string;
  try {
    original = await vault.client.getBlob(
      vault.connection.owner,
      vault.connection.repo,
      body.expectedBlobSha,
    );
  } catch (error) {
    return githubWriteError(error);
  }
  const parsed = parseFrontmatter(original);
  if (!parsed.hasFrontmatter || parsed.errors.length > 0) {
    return errorResponse(
      "invalid-document",
      "Corrige los errores estructurales del frontmatter antes de guardar.",
      422,
      parsed.errors.map((error) => ({
        field: "frontmatter",
        message: `${error.message} (línea ${error.line})`,
      })),
    );
  }
  if (
    parsed.data.type !== "story" ||
    parsed.data.id !== storyId ||
    parsed.data.project !== project
  ) {
    return errorResponse(
      "invalid-document",
      "El type, ID o proyecto del frontmatter no coincide con la story indexada.",
      422,
    );
  }

  let draft: StoryDraft;
  let candidate: string;
  if (body.mode === "status") {
    if (
      typeof body.status !== "string" ||
      !WORKFLOW_STATUSES.includes(body.status as WorkflowStatus)
    ) {
      return errorResponse("invalid-status", "El estado no es canónico.", 422);
    }
    draft = {
      ...fieldsFromFrontmatter(parsed.data),
      id: storyId,
      project,
      status: body.status as WorkflowStatus,
      body: parsed.body,
    };
    candidate = updateStoryStatus(original, draft.status);
  } else if (body.mode === "edit" && body.draft) {
    draft = {
      ...body.draft,
      id: storyId,
      project,
    };
    candidate = updateStoryDocument(original, draft);
  } else {
    return errorResponse("invalid-request", "Petición de edición inválida.", 400);
  }

  const issues = validateStoryDraft(draft, vault.documents, storyId);
  if (issues.length > 0) {
    return errorResponse(
      "validation",
      "La story no cumple el schema o sus referencias.",
      422,
      issues,
      getReadinessChecks(draft),
    );
  }

  try {
    const committed = await commitMarkdownFile(vault.client, {
      owner: vault.connection.owner,
      repo: vault.connection.repo,
      branch: vault.connection.branch,
      path: document.path,
      content: candidate,
      expectedRevision: body.expectedRevision,
      expectedBlobSha: body.expectedBlobSha,
      message:
        body.mode === "status"
          ? `Product OS: ${storyId} → ${draft.status}`
          : `Product OS: actualizar ${storyId}`,
    });
    const refresh = await refreshIndex({
      db: getDb(),
      client: vault.client,
      connection: vault.connection,
    });
    if (!refresh.ok || !refresh.revision) {
      return errorResponse(
        "refresh-failed",
        `El commit ${committed.commitSha.slice(0, 10)} se creó, pero no se pudo refrescar el índice: ${refresh.status.message ?? "error desconocido"}`,
        502,
      );
    }
    const response: WriteSuccessResponse = {
      ok: true,
      commitSha: committed.commitSha,
      blobSha: committed.blobSha,
      revision: refresh.revision,
      path: document.path,
    };
    return Response.json(response);
  } catch (error) {
    if (error instanceof GitHubError && error.code === "conflict") {
      return await staleIndexConflict(
        vault,
        document.path,
        body.expectedRevision,
        body.expectedBlobSha,
        candidate,
        error.message,
      );
    }
    return githubWriteError(error);
  }
}

async function staleIndexConflict(
  vault: NonNullable<ReturnType<typeof getConnectedVault>>,
  path: string,
  localRevision: string,
  localBlobSha: string,
  localContent: string | null,
  message = "La revisión leída ya no es la actual. No se sobrescribió ningún cambio.",
): Promise<Response> {
  let remote = {
    revision: vault.connection.indexedRevision ?? "",
    blobSha: null as string | null,
    content: null as string | null,
  };
  try {
    remote = await readRemoteFile(vault.client, vault.connection, path);
  } catch {
    // The conflict itself remains actionable even if the follow-up read fails.
  }
  await refreshIndex({
    db: getDb(),
    client: vault.client,
    connection: vault.connection,
  }).catch(() => undefined);
  const response: WriteConflictResponse = {
    ok: false,
    code: "conflict",
    message,
    local: {
      revision: localRevision,
      blobSha: localBlobSha || null,
      content: localContent,
    },
    remote,
  };
  return Response.json(response, { status: 409 });
}

async function localCandidate(
  vault: NonNullable<ReturnType<typeof getConnectedVault>>,
  request: StoryWriteRequest,
  project: string,
  storyId: string,
): Promise<string | null> {
  try {
    const original = await vault.client.getBlob(
      vault.connection.owner,
      vault.connection.repo,
      request.expectedBlobSha,
    );
    if (
      request.mode === "status" &&
      request.status &&
      WORKFLOW_STATUSES.includes(request.status)
    ) {
      return updateStoryStatus(original, request.status);
    }
    if (request.mode === "edit" && request.draft) {
      return updateStoryDocument(original, {
        ...request.draft,
        id: storyId,
        project,
      });
    }
  } catch {
    // A missing old blob still yields a conflict with an explicit empty local side.
  }
  return null;
}

function githubWriteError(error: unknown): Response {
  if (error instanceof GitHubError) {
    const status =
      error.code === "protected" || error.code === "no_access"
        ? 403
        : error.code === "not_found" || error.code === "branch_missing"
          ? 404
          : 502;
    return errorResponse(error.code, error.message, status);
  }
  return errorResponse("unexpected", "Error inesperado al guardar.", 500);
}

function errorResponse(
  code: string,
  message: string,
  status: number,
  issues?: Array<{ field: string; message: string }>,
  readiness?: ReturnType<typeof getReadinessChecks>,
): Response {
  const response: WriteErrorResponse = {
    ok: false,
    code,
    message,
    issues,
    readiness,
  };
  return Response.json(response, { status });
}

async function readJson<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}
