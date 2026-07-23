import { requireApiSession } from "@/lib/auth/require-session";
import { GitHubError } from "@/lib/github/client";
import { instanceGitHubClient } from "@/lib/github/factory";

/**
 * Validates access to owner/repo with a provided PAT and lists branches so the
 * operator can pick a valid one. The token is used only for this request and is
 * never persisted here nor returned in the response.
 */
export async function POST(request: Request): Promise<Response> {
  const unauthorized = await requireApiSession();
  if (unauthorized) {
    return unauthorized;
  }

  let owner: unknown;
  let repo: unknown;
  let token: unknown;
  try {
    const body = (await request.json()) as Record<string, unknown>;
    owner = body.owner;
    repo = body.repo;
    token = body.token;
  } catch {
    return Response.json({ error: "Petición inválida." }, { status: 400 });
  }

  if (!isNonEmpty(owner) || !isNonEmpty(repo) || !isNonEmpty(token)) {
    return Response.json(
      { error: "Indica owner, repo y token." },
      { status: 400 },
    );
  }

  try {
    const client = instanceGitHubClient(token);
    const info = await client.validateAccess(owner, repo);
    const branches = await client.listBranches(owner, repo);
    return Response.json({
      owner: info.owner,
      repo: info.repo,
      defaultBranch: info.defaultBranch,
      branches,
    });
  } catch (error) {
    return githubErrorResponse(error);
  }
}

export function isNonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function githubErrorResponse(error: unknown): Response {
  if (error instanceof GitHubError) {
    return Response.json(
      { error: error.message, code: error.code },
      { status: error.code === "temporary" ? 502 : 400 },
    );
  }
  return Response.json(
    { error: "Error inesperado al contactar con GitHub." },
    { status: 500 },
  );
}
