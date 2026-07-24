import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";

import { closeDb, getDb } from "@/lib/db/connection";
import {
  getConnection,
  getConnectionStatus,
  getDocuments,
  saveConnection,
} from "@/lib/db/repository";
import { GitHubError, type GitHubClient, type TreeEntry } from "@/lib/github/client";
import { refreshIndex } from "./refresh";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir) {
      closeDb({ SQLITE_PATH: join(dir, "t.sqlite") }, dir);
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

function freshDb() {
  const dir = mkdtempSync(join(tmpdir(), "poa-refresh-"));
  dirs.push(dir);
  const db = getDb({ SQLITE_PATH: join(dir, "t.sqlite") }, dir);
  saveConnection(db, {
    owner: "acme",
    repo: "vault",
    branch: "main",
    encryptedPat: "sealed",
  });
  return db;
}

/** A scriptable in-memory GitHub server for the refresh integration test. */
interface FakeState {
  head: string;
  tree: TreeEntry[];
  blobs: Record<string, string>;
}

function fakeGitHub(state: FakeState): GitHubClient {
  return {
    async validateAccess(owner, repo) {
      return { owner, repo, defaultBranch: "main" };
    },
    async listBranches() {
      return ["main"];
    },
    async getBranchHead() {
      if (state.head === "MISSING") {
        throw new GitHubError("branch_missing", "La rama no existe.");
      }
      return state.head;
    },
    async getTree() {
      return { entries: state.tree, truncated: false };
    },
    async getBlob(_owner, _repo, sha) {
      return state.blobs[sha];
    },
    async getCommitTree() {
      throw new Error("not used by refresh tests");
    },
    async createBlob() {
      throw new Error("not used by refresh tests");
    },
    async createTree() {
      throw new Error("not used by refresh tests");
    },
    async createCommit() {
      throw new Error("not used by refresh tests");
    },
    async updateBranch() {
      throw new Error("not used by refresh tests");
    },
  };
}

describe("refreshIndex (integration)", () => {
  it("indexes on setup and updates SHA + index on a later refresh", async () => {
    const db = freshDb();
    const connection = getConnection(db)!;

    const state: FakeState = {
      head: "head1",
      tree: [
        { path: "01 Projects/demo/project.md", type: "blob", sha: "p1" },
        { path: "01 Projects/demo/stories/S1.md", type: "blob", sha: "s1" },
      ] as TreeEntry[],
      blobs: {
        p1: "---\nid: demo\ntype: project\ntitle: Demo\n---\n",
        s1: "---\nid: S1\ntype: story\ntitle: Story 1\n---\n",
      },
    };
    const client = fakeGitHub(state);

    const first = await refreshIndex({ db, client, connection });
    assert.equal(first.ok, true);
    assert.equal(first.revision, "head1");
    assert.equal(getConnectionStatus(db)?.indexedRevision, "head1");
    assert.equal(getDocuments(db).length, 2);

    // Remote advances: a new story appears at a new revision.
    state.head = "head2";
    state.tree.push({
      path: "01 Projects/demo/stories/S2.md",
      type: "blob",
      sha: "s2",
    });
    state.blobs.s2 = "---\nid: S2\ntype: story\ntitle: Story 2\n---\n";

    const second = await refreshIndex({ db, client, connection });
    assert.equal(second.ok, true);
    assert.equal(second.revision, "head2");
    assert.equal(getConnectionStatus(db)?.indexedRevision, "head2");
    assert.equal(getDocuments(db).length, 3);
  });

  it("keeps the last confirmed index when the branch disappears", async () => {
    const db = freshDb();
    const connection = getConnection(db)!;

    const state: FakeState = {
      head: "head1",
      tree: [
        { path: "01 Projects/demo/project.md", type: "blob", sha: "p1" },
      ] as TreeEntry[],
      blobs: { p1: "---\nid: demo\ntype: project\ntitle: Demo\n---\n" },
    };
    const client = fakeGitHub(state);

    await refreshIndex({ db, client, connection });
    assert.equal(getDocuments(db).length, 1);

    // Branch is deleted remotely.
    state.head = "MISSING";
    const failed = await refreshIndex({ db, client, connection });

    assert.equal(failed.ok, false);
    assert.equal(failed.status.state, "error");
    assert.equal(failed.status.code, "branch_missing");
    // Index and revision are preserved.
    assert.equal(getDocuments(db).length, 1);
    assert.equal(getConnectionStatus(db)?.indexedRevision, "head1");
    assert.equal(getConnectionStatus(db)?.lastStatus?.state, "error");
  });

  it("keeps the confirmed connection and index when replacing it fails", async () => {
    const db = freshDb();
    const oldConnection = getConnection(db)!;
    const oldState: FakeState = {
      head: "old-revision",
      tree: [
        { path: "01 Projects/old/project.md", type: "blob", sha: "old-project" },
      ] as TreeEntry[],
      blobs: {
        "old-project": "---\nid: old\ntype: project\ntitle: Old vault\n---\n",
      },
    };

    const confirmed = await refreshIndex({
      db,
      client: fakeGitHub(oldState),
      connection: oldConnection,
    });
    assert.equal(confirmed.ok, true);

    const requested: Array<[string, string, string]> = [];
    const failingClient = fakeGitHub({ head: "MISSING", tree: [], blobs: {} });
    const originalGetBranchHead = failingClient.getBranchHead;
    failingClient.getBranchHead = async (owner, repo, branch) => {
      requested.push([owner, repo, branch]);
      return originalGetBranchHead(owner, repo, branch);
    };
    const candidateConnection = {
      owner: "other-owner",
      repo: "other-vault",
      branch: "next",
      encryptedPat: "new-sealed-token",
    };

    const failed = await refreshIndex({
      db,
      client: failingClient,
      connection: candidateConnection,
      candidateConnection,
    });

    assert.equal(failed.ok, false);
    assert.deepEqual(requested, [["other-owner", "other-vault", "next"]]);
    assert.equal(getConnection(db)?.owner, "acme");
    assert.equal(getConnection(db)?.repo, "vault");
    assert.equal(getConnection(db)?.branch, "main");
    assert.equal(getConnection(db)?.encryptedPat, "sealed");
    assert.equal(getConnectionStatus(db)?.indexedRevision, "old-revision");
    assert.equal(getConnectionStatus(db)?.lastStatus?.state, "ok");
    assert.deepEqual(
      getDocuments(db).map((document) => document.path),
      ["01 Projects/old/project.md"],
    );
  });
});
