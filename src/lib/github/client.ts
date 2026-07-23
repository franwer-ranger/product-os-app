/**
 * Server-side GitHub REST client. The PAT is sent only in the Authorization
 * header and never interpolated into error messages, URLs or logs. Errors are
 * mapped to a typed {@link GitHubError} with an actionable cause so the UI can
 * explain what the operator should do.
 *
 * `fetchImpl` is injectable so tests can drive every branch without network
 * access or a real token.
 */

export type GitHubErrorCode =
  | "unauthorized"
  | "no_access"
  | "branch_missing"
  | "rate_limit"
  | "temporary"
  | "not_found"
  | "conflict"
  | "protected";

export class GitHubError extends Error {
  constructor(
    readonly code: GitHubErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "GitHubError";
  }
}

export interface GitHubClientOptions {
  token: string;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}

export interface RepoInfo {
  owner: string;
  repo: string;
  defaultBranch: string;
}

export interface TreeEntry {
  path: string;
  type: "blob" | "tree";
  sha: string;
}

const DEFAULT_BASE_URL = "https://api.github.com";

export function createGitHubClient(options: GitHubClientOptions) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseUrl = options.baseUrl ?? DEFAULT_BASE_URL;
  const token = options.token;

  async function request(
    path: string,
    init: Omit<RequestInit, "headers"> & {
      headers?: Record<string, string>;
    } = {},
  ): Promise<Response> {
    let response: Response;
    try {
      response = await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "product-os-app",
          ...init.headers,
        },
      });
    } catch {
      // Network failure — the token is never part of this message.
      throw new GitHubError(
        "temporary",
        "No se pudo contactar con GitHub. Revisa tu conexión e inténtalo de nuevo.",
      );
    }
    return response;
  }

  async function assertOk(
    response: Response,
    notFoundCode: GitHubErrorCode,
    operation: "read" | "write-ref" = "read",
  ): Promise<void> {
    if (response.ok) {
      return;
    }
    throw await mapError(response, notFoundCode, operation);
  }

  return {
    async validateAccess(owner: string, repo: string): Promise<RepoInfo> {
      const response = await request(`/repos/${enc(owner)}/${enc(repo)}`);
      await assertOk(response, "no_access");
      const body = (await response.json()) as { default_branch: string };
      return { owner, repo, defaultBranch: body.default_branch };
    },

    async listBranches(owner: string, repo: string): Promise<string[]> {
      const branches: string[] = [];
      let page = 1;
      // Paginate so repos with many branches still list fully.
      for (;;) {
        const response = await request(
          `/repos/${enc(owner)}/${enc(repo)}/branches?per_page=100&page=${page}`,
        );
        await assertOk(response, "no_access");
        const chunk = (await response.json()) as Array<{ name: string }>;
        branches.push(...chunk.map((b) => b.name));
        if (chunk.length < 100) {
          break;
        }
        page += 1;
      }
      return branches;
    },

    async getBranchHead(
      owner: string,
      repo: string,
      branch: string,
    ): Promise<string> {
      const response = await request(
        `/repos/${enc(owner)}/${enc(repo)}/branches/${enc(branch)}`,
      );
      await assertOk(response, "branch_missing");
      const body = (await response.json()) as { commit: { sha: string } };
      return body.commit.sha;
    },

    async getTree(
      owner: string,
      repo: string,
      sha: string,
    ): Promise<{ entries: TreeEntry[]; truncated: boolean }> {
      const response = await request(
        `/repos/${enc(owner)}/${enc(repo)}/git/trees/${enc(sha)}?recursive=1`,
      );
      await assertOk(response, "not_found");
      const body = (await response.json()) as {
        tree: TreeEntry[];
        truncated: boolean;
      };
      return {
        entries: body.tree.filter(
          (e) => e.type === "blob" || e.type === "tree",
        ),
        truncated: body.truncated,
      };
    },

    async getBlob(owner: string, repo: string, sha: string): Promise<string> {
      const response = await request(
        `/repos/${enc(owner)}/${enc(repo)}/git/blobs/${enc(sha)}`,
      );
      await assertOk(response, "not_found");
      const body = (await response.json()) as {
        content: string;
        encoding: string;
      };
      if (body.encoding !== "base64") {
        throw new GitHubError(
          "temporary",
          "GitHub devolvió un blob en un formato inesperado.",
        );
      }
      return Buffer.from(body.content, "base64").toString("utf8");
    },

    async getCommitTree(
      owner: string,
      repo: string,
      commitSha: string,
    ): Promise<string> {
      const response = await request(
        `/repos/${enc(owner)}/${enc(repo)}/git/commits/${enc(commitSha)}`,
      );
      await assertOk(response, "not_found");
      const body = (await response.json()) as { tree: { sha: string } };
      return body.tree.sha;
    },

    async createBlob(
      owner: string,
      repo: string,
      content: string,
    ): Promise<string> {
      const response = await request(
        `/repos/${enc(owner)}/${enc(repo)}/git/blobs`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content, encoding: "utf-8" }),
        },
      );
      await assertOk(response, "not_found");
      const body = (await response.json()) as { sha: string };
      return body.sha;
    },

    async createTree(
      owner: string,
      repo: string,
      baseTree: string,
      path: string,
      blobSha: string,
    ): Promise<string> {
      const response = await request(
        `/repos/${enc(owner)}/${enc(repo)}/git/trees`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            base_tree: baseTree,
            tree: [
              {
                path,
                mode: "100644",
                type: "blob",
                sha: blobSha,
              },
            ],
          }),
        },
      );
      await assertOk(response, "not_found");
      const body = (await response.json()) as { sha: string };
      return body.sha;
    },

    async createCommit(
      owner: string,
      repo: string,
      message: string,
      treeSha: string,
      parentSha: string,
    ): Promise<string> {
      const response = await request(
        `/repos/${enc(owner)}/${enc(repo)}/git/commits`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message,
            tree: treeSha,
            parents: [parentSha],
          }),
        },
      );
      await assertOk(response, "not_found");
      const body = (await response.json()) as { sha: string };
      return body.sha;
    },

    async updateBranch(
      owner: string,
      repo: string,
      branch: string,
      commitSha: string,
    ): Promise<void> {
      const response = await request(
        `/repos/${enc(owner)}/${enc(repo)}/git/refs/heads/${enc(branch)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sha: commitSha, force: false }),
        },
      );
      await assertOk(response, "branch_missing", "write-ref");
    },
  };
}

export type GitHubClient = ReturnType<typeof createGitHubClient>;

function enc(segment: string): string {
  return encodeURIComponent(segment);
}

async function mapError(
  response: Response,
  notFoundCode: GitHubErrorCode,
  operation: "read" | "write-ref",
): Promise<GitHubError> {
  const remaining = response.headers.get("x-ratelimit-remaining");
  const responseMessage = await readResponseMessage(response);

  if (response.status === 401) {
    return new GitHubError(
      "unauthorized",
      "La credencial de GitHub no es válida o fue revocada. Genera un nuevo token con permiso Contents: read and write.",
    );
  }
  if (response.status === 429) {
    return new GitHubError("rate_limit", rateLimitMessage(response));
  }
  if (response.status === 403) {
    if (remaining === "0") {
      return new GitHubError("rate_limit", rateLimitMessage(response));
    }
    if (operation === "write-ref") {
      return new GitHubError(
        "protected",
        "GitHub rechazó el commit. Revisa que el token tenga Contents: read and write y que la rama permita commits directos.",
      );
    }
    return new GitHubError(
      "no_access",
      "El token no tiene acceso a este recurso. Revisa los permisos y que el repositorio esté incluido.",
    );
  }
  if (response.status === 409) {
    return new GitHubError(
      "conflict",
      "La rama cambió desde la revisión leída. No se sobrescribió ningún cambio.",
    );
  }
  if (response.status === 422 && operation === "write-ref") {
    if (/protected|ruleset|required status check/i.test(responseMessage)) {
      return new GitHubError(
        "protected",
        "La rama está protegida y no admite este commit directo.",
      );
    }
    return new GitHubError(
      "conflict",
      "La rama avanzó antes de publicar el commit. No se sobrescribió ningún cambio.",
    );
  }
  if (response.status === 404) {
    if (notFoundCode === "branch_missing") {
      return new GitHubError(
        "branch_missing",
        "La rama configurada no existe en el repositorio. Selecciona una rama válida.",
      );
    }
    if (notFoundCode === "no_access") {
      return new GitHubError(
        "no_access",
        "No se encontró el repositorio o el token no puede verlo. Revisa owner/repo y los permisos.",
      );
    }
    return new GitHubError("not_found", "GitHub no encontró el recurso solicitado.");
  }
  if (response.status >= 500) {
    return new GitHubError(
      "temporary",
      "GitHub está devolviendo errores temporales. Inténtalo de nuevo en unos minutos.",
    );
  }
  return new GitHubError(
    "temporary",
    `GitHub respondió con un estado inesperado (${response.status}).`,
  );
}

async function readResponseMessage(response: Response): Promise<string> {
  try {
    const body = (await response.clone().json()) as { message?: unknown };
    return typeof body.message === "string" ? body.message : "";
  } catch {
    return "";
  }
}

function rateLimitMessage(response: Response): string {
  const reset = response.headers.get("x-ratelimit-reset");
  if (reset) {
    const when = new Date(Number(reset) * 1000);
    if (!Number.isNaN(when.getTime())) {
      return `Se alcanzó el límite de peticiones de GitHub. Vuelve a intentarlo después de ${when.toISOString()}.`;
    }
  }
  return "Se alcanzó el límite de peticiones de GitHub. Espera unos minutos e inténtalo de nuevo.";
}
