import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";

import { closeDb, getDb } from "./connection";
import {
  getConnection,
  getConnectionStatus,
  getDiagnostics,
  getDocuments,
  replaceIndex,
  saveConnection,
} from "./repository";
import type { IndexedDocument, VaultIndex } from "@/lib/vault/types";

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
  const dir = mkdtempSync(join(tmpdir(), "poa-repo-"));
  dirs.push(dir);
  const env = { SQLITE_PATH: join(dir, "t.sqlite") };
  return getDb(env, dir);
}

function makeDoc(path: string): IndexedDocument {
  return {
    path,
    type: "story",
    docId: path,
    title: "T",
    status: "ready",
    priority: "high",
    epic: null,
    project: "demo",
    blobSha: `sha-${path}`,
    extra: { id: path },
  };
}

function index(paths: string[]): VaultIndex {
  return { documents: paths.map(makeDoc), diagnostics: [] };
}

describe("connection persistence", () => {
  it("stores a connection and never exposes the PAT in the status", () => {
    const db = freshDb();
    saveConnection(db, {
      owner: "acme",
      repo: "vault",
      branch: "main",
      encryptedPat: "v1:sealed",
    });

    const status = getConnectionStatus(db);
    assert.ok(status);
    assert.equal(status.owner, "acme");
    assert.equal(status.hasToken, true);
    assert.ok(!Object.values(status).includes("v1:sealed"));
    assert.ok(!("encryptedPat" in status));

    // The sealed PAT is only reachable through the internal accessor.
    assert.equal(getConnection(db)?.encryptedPat, "v1:sealed");
  });
});

describe("replaceIndex", () => {
  it("replaces documents, diagnostics and revision", () => {
    const db = freshDb();
    saveConnection(db, {
      owner: "a",
      repo: "b",
      branch: "main",
      encryptedPat: "x",
    });
    replaceIndex(db, {
      revision: "rev1",
      index: {
        documents: [makeDoc("01 Projects/demo/stories/S1.md")],
        diagnostics: [
          {
            path: "01 Projects/demo/stories/Sbad.md",
            code: "invalid-frontmatter",
            message: "roto",
            severity: "error",
          },
        ],
      },
      status: { state: "ok", at: "2026-07-22T00:00:00.000Z" },
    });

    assert.equal(getDocuments(db).length, 1);
    assert.equal(getDiagnostics(db).length, 1);
    assert.equal(getConnectionStatus(db)?.indexedRevision, "rev1");
  });

  it("rolls back and keeps the last confirmed index when a write fails", () => {
    const db = freshDb();
    saveConnection(db, {
      owner: "a",
      repo: "b",
      branch: "main",
      encryptedPat: "x",
    });
    replaceIndex(db, {
      revision: "rev1",
      index: index(["01 Projects/demo/stories/S1.md"]),
      status: { state: "ok", at: "t1" },
    });

    // A document with a null path violates NOT NULL mid-transaction.
    const broken = index(["01 Projects/demo/stories/S2.md"]);
    (broken.documents[0] as { path: unknown }).path = null;

    assert.throws(() =>
      replaceIndex(db, {
        revision: "rev2",
        index: broken,
        status: { state: "ok", at: "t2" },
        connection: {
          owner: "new-owner",
          repo: "new-vault",
          branch: "next",
          encryptedPat: "new-token",
        },
      }),
    );

    // Prior connection, index and revision survive the failed refresh.
    assert.equal(getConnection(db)?.owner, "a");
    assert.equal(getConnection(db)?.repo, "b");
    assert.equal(getConnection(db)?.branch, "main");
    assert.equal(getConnection(db)?.encryptedPat, "x");
    assert.equal(getDocuments(db).length, 1);
    assert.equal(getDocuments(db)[0].path, "01 Projects/demo/stories/S1.md");
    assert.equal(getConnectionStatus(db)?.indexedRevision, "rev1");
  });
});
