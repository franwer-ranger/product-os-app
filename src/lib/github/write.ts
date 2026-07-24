import { GitHubError, type GitHubClient } from "@/lib/github/client";

export interface RepositoryRef {
  owner: string;
  repo: string;
  branch: string;
}

export interface CommitMarkdownInput extends RepositoryRef {
  path: string;
  content: string;
  expectedRevision: string;
  expectedBlobSha?: string;
  message: string;
}

export interface RemoteFile {
  revision: string;
  blobSha: string | null;
  content: string | null;
}

/**
 * Creates a one-file commit rooted at the revision the UI read, then advances
 * the branch without force. A concurrent branch advance makes the ref update
 * non-fast-forward, so GitHub rejects it instead of overwriting remote work.
 */
export async function commitMarkdownFile(
  client: GitHubClient,
  input: CommitMarkdownInput,
): Promise<{ commitSha: string; blobSha: string }> {
  const currentHead = await client.getBranchHead(
    input.owner,
    input.repo,
    input.branch,
  );
  if (currentHead !== input.expectedRevision) {
    throw new GitHubError(
      "conflict",
      "La rama cambió desde la revisión leída. No se creó ningún commit.",
    );
  }

  const tree = await client.getTree(
    input.owner,
    input.repo,
    input.expectedRevision,
  );
  const currentEntry = tree.entries.find(
    (entry) => entry.type === "blob" && entry.path === input.path,
  );
  if (input.expectedBlobSha) {
    if (!currentEntry || currentEntry.sha !== input.expectedBlobSha) {
      throw new GitHubError(
        "conflict",
        "El archivo fue modificado, movido o borrado desde la lectura.",
      );
    }
  } else if (currentEntry) {
    throw new GitHubError(
      "conflict",
      "Ya existe un archivo con el nombre calculado para la story.",
    );
  }

  const baseTree = await client.getCommitTree(
    input.owner,
    input.repo,
    input.expectedRevision,
  );
  const blobSha = await client.createBlob(
    input.owner,
    input.repo,
    input.content,
  );
  const treeSha = await client.createTree(
    input.owner,
    input.repo,
    baseTree,
    input.path,
    blobSha,
  );
  const commitSha = await client.createCommit(
    input.owner,
    input.repo,
    input.message,
    treeSha,
    input.expectedRevision,
  );
  await client.updateBranch(
    input.owner,
    input.repo,
    input.branch,
    commitSha,
  );
  return { commitSha, blobSha };
}

export async function readRemoteFile(
  client: GitHubClient,
  repository: RepositoryRef,
  path: string,
  revision?: string,
): Promise<RemoteFile> {
  const resolvedRevision =
    revision ??
    (await client.getBranchHead(
      repository.owner,
      repository.repo,
      repository.branch,
    ));
  const tree = await client.getTree(
    repository.owner,
    repository.repo,
    resolvedRevision,
  );
  const entry = tree.entries.find(
    (candidate) => candidate.type === "blob" && candidate.path === path,
  );
  if (!entry) {
    return { revision: resolvedRevision, blobSha: null, content: null };
  }
  return {
    revision: resolvedRevision,
    blobSha: entry.sha,
    content: await client.getBlob(
      repository.owner,
      repository.repo,
      entry.sha,
    ),
  };
}
