import type { DatabaseSync } from "node:sqlite";

import { decryptSecret } from "@/lib/crypto";
import { getDb } from "@/lib/db/connection";
import {
  getConnection,
  recordRefreshStatus,
  replaceIndex,
  type RefreshStatus,
  type SaveConnectionInput,
  type StoredConnection,
} from "@/lib/db/repository";
import type { EnvLike } from "@/lib/sqlite";
import { isVaultCandidate } from "@/lib/vault/classify";
import { GitHubError, type GitHubClient } from "@/lib/github/client";
import { buildIndex, type FileContent } from "@/lib/vault/index";
import type { VaultIndex } from "@/lib/vault/types";

export interface RefreshDeps {
  db: DatabaseSync;
  client: GitHubClient;
  connection: Pick<StoredConnection, "owner" | "repo" | "branch">;
  candidateConnection?: SaveConnectionInput;
  now?: () => string;
}

export interface RefreshResult {
  ok: boolean;
  revision?: string;
  status: RefreshStatus;
  documentCount?: number;
  diagnosticCount?: number;
}

/**
 * Re-reads the configured branch, rebuilds the index and swaps it atomically.
 * On any GitHub failure the previous confirmed index is preserved and an
 * actionable status is recorded.
 */
export async function refreshIndex(deps: RefreshDeps): Promise<RefreshResult> {
  const now = deps.now ?? (() => new Date().toISOString());
  const { owner, repo, branch } = deps.connection;

  try {
    const revision = await deps.client.getBranchHead(owner, repo, branch);
    const tree = await deps.client.getTree(owner, repo, revision);

    const allPaths = tree.entries
      .filter((e) => e.type === "blob" && e.path.endsWith(".md"))
      .map((e) => e.path);

    const candidates = tree.entries.filter(
      (e) => e.type === "blob" && isVaultCandidate(e.path),
    );

    const files: FileContent[] = [];
    for (const entry of candidates) {
      const content = await deps.client.getBlob(owner, repo, entry.sha);
      files.push({ path: entry.path, blobSha: entry.sha, content });
    }

    const index: VaultIndex = buildIndex({ files, allPaths });
    if (tree.truncated) {
      index.diagnostics.push({
        path: "01 Projects/",
        code: "invalid-frontmatter",
        message:
          "El árbol del repositorio es demasiado grande y GitHub lo truncó; algunos documentos podrían faltar.",
        severity: "warning",
      });
    }

    const status: RefreshStatus = { state: "ok", at: now() };
    replaceIndex(
      deps.db,
      { revision, index, status, connection: deps.candidateConnection },
      now(),
    );

    return {
      ok: true,
      revision,
      status,
      documentCount: index.documents.length,
      diagnosticCount: index.diagnostics.length,
    };
  } catch (error) {
    const status = errorStatus(error, now());
    // A candidate connection is not confirmed until its index succeeds. Keep
    // every field of the prior connection and index untouched on failure.
    if (!deps.candidateConnection) {
      recordRefreshStatus(deps.db, status, now());
    }
    return { ok: false, status };
  }
}

function errorStatus(error: unknown, at: string): RefreshStatus {
  if (error instanceof GitHubError) {
    return { state: "error", code: error.code, message: error.message, at };
  }
  return {
    state: "error",
    code: "unexpected",
    message: "Ocurrió un error inesperado al indexar el vault.",
    at,
  };
}

export type InstanceRefreshResult =
  | { ok: true; result: RefreshResult }
  | { ok: false; reason: "not_configured" };

/**
 * Convenience entry point for route handlers: loads the stored connection,
 * decrypts the PAT in memory, builds a client and runs the refresh.
 */
export async function refreshInstanceIndex(
  createClient: (token: string) => GitHubClient,
  env: EnvLike = process.env,
  cwd: string = process.cwd(),
): Promise<InstanceRefreshResult> {
  const db = getDb(env, cwd);
  const connection = getConnection(db);
  if (!connection) {
    return { ok: false, reason: "not_configured" };
  }
  const token = decryptSecret(connection.encryptedPat, env);
  const client = createClient(token);
  const result = await refreshIndex({ db, client, connection });
  return { ok: true, result };
}
