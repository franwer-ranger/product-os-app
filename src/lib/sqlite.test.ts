import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  DEFAULT_SQLITE_PATH,
  getSqlitePath,
  openSqlite,
  pingSqlite,
} from "./sqlite";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "poa-sqlite-"));
  tempDirs.push(dir);
  return dir;
}

describe("getSqlitePath", () => {
  it("uses the default relative path when SQLITE_PATH is unset", () => {
    const cwd = "/tmp/product-os-app";
    assert.equal(getSqlitePath({}, cwd), join(cwd, DEFAULT_SQLITE_PATH));
  });

  it("honors an absolute SQLITE_PATH", () => {
    assert.equal(
      getSqlitePath({ SQLITE_PATH: "/var/lib/product-os/app.sqlite" }, "/tmp"),
      "/var/lib/product-os/app.sqlite",
    );
  });

  it("resolves a relative SQLITE_PATH against cwd", () => {
    const cwd = "/tmp/instance";
    assert.equal(
      getSqlitePath({ SQLITE_PATH: "state/ops.sqlite" }, cwd),
      join(cwd, "state/ops.sqlite"),
    );
  });
});

describe("openSqlite / pingSqlite", () => {
  it("creates the parent directory and accepts a connectivity probe", () => {
    const cwd = makeTempDir();
    const path = join(cwd, "data", "product-os.sqlite");
    const env = { SQLITE_PATH: path };

    const db = openSqlite(env, cwd);
    try {
      const row = db.prepare("select 1 as ok").get() as { ok: number };
      assert.equal(row.ok, 1);
    } finally {
      db.close();
    }

    assert.deepEqual(pingSqlite(env, cwd), { ok: true, path });
  });
});
