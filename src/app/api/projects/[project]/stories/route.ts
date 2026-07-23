import { requireApiSession } from "@/lib/auth/require-session";
import { getDb } from "@/lib/db/connection";
import { GitHubError } from "@/lib/github/client";
import {
  commitMarkdownFile,
  readRemoteFile,
} from "@/lib/github/write";
import { parseFrontmatter } from "@/lib/vault/frontmatter";
import { refreshIndex } from "@/lib/vault/refresh";
import {
  createStoryFromTemplate,
  fieldsFromFrontmatter,
  getReadinessChecks,
  storyPath,
  validateStoryDraft,
  type StoryDraft,
} from "@/lib/vault/story";
import {
  findProjectDocument,
  getConnectedVault,
} from "@/lib/vault/server";
import type {
  StoryCreateRequest,
  StoryTemplateResponse,
  WriteConflictResponse,
  WriteErrorResponse,
  WriteSuccessResponse,
} from "@/lib/vault/ui-types";

const TEMPLATE_PATH = "02 Templates/story.md";

interface RouteParams {
  params: Promise<{ project: string }>;
}

export async function GET(
  _request: Request,
  context: RouteParams,
): Promise<Response> {
  const unauthorized = await requireApiSession();
  if (unauthorized) {
    return unauthorized;
  }
  const { project } = await context.params;
  const vault = getConnectedVault();
  const revision = vault?.connection.indexedRevision;
  if (!vault || !revision) {
    return errorResponse("not-configured", "No hay un vault indexado.", 409);
  }
  const projectDocument = findProjectDocument(vault.documents, project);
  if (!projectDocument) {
    return errorResponse("not-found", "Proyecto no encontrado.", 404);
  }

  try {
    const template = await readRemoteFile(
      vault.client,
      vault.connection,
      TEMPLATE_PATH,
      revision,
    );
    if (!template.content) {
      return errorResponse(
        "template-missing",
        `No existe la plantilla canónica ${TEMPLATE_PATH}.`,
        422,
      );
    }
    const parsed = parseFrontmatter(template.content);
    if (!parsed.hasFrontmatter || parsed.errors.length > 0) {
      return errorResponse(
        "template-invalid",
        "La plantilla de stories contiene frontmatter inválido.",
        422,
      );
    }
    const fields = fieldsFromFrontmatter(parsed.data);
    const targetRepository =
      stringValue(projectDocument.extra.repository) || vault.connection.repo;
    const response: StoryTemplateResponse = {
      revision,
      fields: { ...fields, project, target_repository: targetRepository },
      body: parsed.body,
      templatePath: TEMPLATE_PATH,
      pathConvention: `01 Projects/${project}/stories/<ID>-<titulo-kebab>.md`,
    };
    return Response.json(response);
  } catch (error) {
    return githubError(error);
  }
}

export async function POST(
  request: Request,
  context: RouteParams,
): Promise<Response> {
  const unauthorized = await requireApiSession();
  if (unauthorized) {
    return unauthorized;
  }
  const { project } = await context.params;
  const payload = await readJson<StoryCreateRequest>(request);
  if (!payload?.expectedRevision || !payload.draft) {
    return errorResponse("invalid-request", "Petición inválida.", 400);
  }

  const vault = getConnectedVault();
  const revision = vault?.connection.indexedRevision;
  if (!vault || !revision) {
    return errorResponse("not-configured", "No hay un vault indexado.", 409);
  }
  const projectDocument = findProjectDocument(vault.documents, project);
  if (!projectDocument) {
    return errorResponse("not-found", "Proyecto no encontrado.", 404);
  }
  const targetRepository =
    stringValue(projectDocument.extra.repository) || vault.connection.repo;
  const draft: StoryDraft = {
    ...payload.draft,
    project,
    target_repository: targetRepository,
  };
  const path = storyPath(project, draft.id, draft.title);
  if (payload.expectedRevision !== revision) {
    const localContent = await createLocalCandidate(
      vault,
      draft,
      payload.expectedRevision,
      targetRepository,
    );
    return await createConflict(
      vault,
      payload.expectedRevision,
      path,
      "La revisión leída ya no es la actual. Recarga la plantilla.",
      localContent,
    );
  }

  const issues = validateStoryDraft(draft, vault.documents);
  if (issues.length > 0) {
    return errorResponse(
      "validation",
      "La story no cumple el schema o sus referencias.",
      422,
      issues,
      getReadinessChecks(draft),
    );
  }

  let localContent: string | null = null;
  try {
    const template = await readRemoteFile(
      vault.client,
      vault.connection,
      TEMPLATE_PATH,
      revision,
    );
    if (!template.content) {
      return errorResponse(
        "template-missing",
        `No existe la plantilla canónica ${TEMPLATE_PATH}.`,
        422,
      );
    }
    const content = createStoryFromTemplate(
      template.content,
      draft,
      new Date().toISOString().slice(0, 10),
      targetRepository,
    );
    localContent = content;
    const committed = await commitMarkdownFile(vault.client, {
      owner: vault.connection.owner,
      repo: vault.connection.repo,
      branch: vault.connection.branch,
      path,
      content,
      expectedRevision: payload.expectedRevision,
      message: `Product OS: crear ${draft.id}`,
    });
    const refresh = await refreshIndex({
      db: getDb(),
      client: vault.client,
      connection: vault.connection,
    });
    if (!refresh.ok || !refresh.revision) {
      return errorResponse(
        "refresh-failed",
        `El commit ${committed.commitSha.slice(0, 10)} se creó, pero el índice no pudo refrescarse.`,
        502,
      );
    }
    const response: WriteSuccessResponse = {
      ok: true,
      commitSha: committed.commitSha,
      blobSha: committed.blobSha,
      revision: refresh.revision,
      path,
    };
    return Response.json(response, { status: 201 });
  } catch (error) {
    if (error instanceof GitHubError && error.code === "conflict") {
      return await createConflict(
        vault,
        payload.expectedRevision,
        path,
        error.message,
        localContent,
      );
    }
    return githubError(error);
  }
}

async function createConflict(
  vault: NonNullable<ReturnType<typeof getConnectedVault>>,
  localRevision: string,
  path: string | null,
  message: string,
  localContent: string | null = null,
): Promise<Response> {
  const remote = path
    ? await readRemoteFile(vault.client, vault.connection, path).catch(() => ({
        revision: vault.connection.indexedRevision ?? "",
        blobSha: null,
        content: null,
      }))
    : {
        revision:
          (await vault.client
            .getBranchHead(
              vault.connection.owner,
              vault.connection.repo,
              vault.connection.branch,
            )
            .catch(() => vault.connection.indexedRevision)) ?? "",
        blobSha: null,
        content: null,
      };
  const response: WriteConflictResponse = {
    ok: false,
    code: "conflict",
    message,
    local: { revision: localRevision, blobSha: null, content: localContent },
    remote,
  };
  await refreshIndex({
    db: getDb(),
    client: vault.client,
    connection: vault.connection,
  }).catch(() => undefined);
  return Response.json(response, { status: 409 });
}

async function createLocalCandidate(
  vault: NonNullable<ReturnType<typeof getConnectedVault>>,
  draft: StoryDraft,
  revision: string,
  targetRepository: string,
): Promise<string | null> {
  try {
    const template = await readRemoteFile(
      vault.client,
      vault.connection,
      TEMPLATE_PATH,
      revision,
    );
    return template.content
      ? createStoryFromTemplate(
          template.content,
          draft,
          new Date().toISOString().slice(0, 10),
          targetRepository,
        )
      : null;
  } catch {
    return null;
  }
}

function githubError(error: unknown): Response {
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

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}
