import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { GitHubError, type GitHubClient } from "@/lib/github/client";
import { commitMarkdownFile, readRemoteFile } from "./write";

interface FakeState {
  head: string;
  entries: Array<{ path: string; type: "blob" | "tree"; sha: string }>;
  blobs: Record<string, string>;
  writes: string[];
  failUpdate?: GitHubError;
}

function fakeClient(state: FakeState): GitHubClient {
  return {
    async validateAccess(owner, repo) {
      return { owner, repo, defaultBranch: "main" };
    },
    async listBranches() {
      return ["main"];
    },
    async getBranchHead() {
      return state.head;
    },
    async getTree() {
      return { entries: state.entries, truncated: false };
    },
    async getBlob(_owner, _repo, sha) {
      return state.blobs[sha];
    },
    async getCommitTree() {
      return "base-tree";
    },
    async createBlob(_owner, _repo, content) {
      state.writes.push(`blob:${content}`);
      return "new-blob";
    },
    async createTree(_owner, _repo, _base, path) {
      state.writes.push(`tree:${path}`);
      return "new-tree";
    },
    async createCommit(_owner, _repo, message) {
      state.writes.push(`commit:${message}`);
      return "new-commit";
    },
    async updateBranch() {
      state.writes.push("ref");
      if (state.failUpdate) {
        throw state.failUpdate;
      }
      state.head = "new-commit";
    },
  };
}

const base = {
  owner: "acme",
  repo: "vault",
  branch: "main",
  path: "01 Projects/demo/stories/S1.md",
  content: "---\nstatus: review\n---\n",
  expectedRevision: "rev-1",
  expectedBlobSha: "blob-1",
  message: "Product OS: S1 → review",
};

describe("optimistic GitHub writes", () => {
  it("commits one Markdown path from the exact revision and advances without force", async () => {
    const state: FakeState = {
      head: "rev-1",
      entries: [{ path: base.path, type: "blob", sha: "blob-1" }],
      blobs: { "blob-1": "---\nstatus: backlog\n---\n" },
      writes: [],
    };
    const result = await commitMarkdownFile(fakeClient(state), base);
    assert.deepEqual(result, {
      commitSha: "new-commit",
      blobSha: "new-blob",
    });
    assert.deepEqual(state.writes, [
      `blob:${base.content}`,
      `tree:${base.path}`,
      `commit:${base.message}`,
      "ref",
    ]);
  });

  it("rejects the second editor before creating commit objects", async () => {
    const state: FakeState = {
      head: "rev-2",
      entries: [{ path: base.path, type: "blob", sha: "blob-2" }],
      blobs: { "blob-2": "remote" },
      writes: [],
    };
    await assert.rejects(commitMarkdownFile(fakeClient(state), base), (error) => {
      assert.equal((error as GitHubError).code, "conflict");
      return true;
    });
    assert.deepEqual(state.writes, []);
  });

  it("rejects a moved or deleted file and exposes the remote absence", async () => {
    const state: FakeState = {
      head: "rev-1",
      entries: [],
      blobs: {},
      writes: [],
    };
    const client = fakeClient(state);
    await assert.rejects(commitMarkdownFile(client, base), (error) => {
      assert.equal((error as GitHubError).code, "conflict");
      return true;
    });
    const remote = await readRemoteFile(client, base, base.path);
    assert.equal(remote.content, null);
    assert.equal(remote.blobSha, null);
  });

  it("does not force a protected branch update", async () => {
    const state: FakeState = {
      head: "rev-1",
      entries: [{ path: base.path, type: "blob", sha: "blob-1" }],
      blobs: { "blob-1": "original" },
      writes: [],
      failUpdate: new GitHubError("protected", "Rama protegida."),
    };
    await assert.rejects(commitMarkdownFile(fakeClient(state), base), (error) => {
      assert.equal((error as GitHubError).code, "protected");
      return true;
    });
    assert.equal(state.head, "rev-1");
    assert.equal(state.writes.at(-1), "ref");
  });
});
