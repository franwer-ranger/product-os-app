import type { DatabaseSync } from "node:sqlite";

import { getSqlitePath, openSqlite, type EnvLike } from "@/lib/sqlite";
import { applySchema } from "@/lib/db/schema";

/**
 * Cached operational database handles, keyed by resolved path. The instance is
 * single-node, so one handle per path is reused across requests; tests pass a
 * temp path and can dispose it with {@link closeDb}.
 */
const handles = new Map<string, DatabaseSync>();

export function getDb(
  env: EnvLike = process.env,
  cwd: string = process.cwd(),
): DatabaseSync {
  const path = getSqlitePath(env, cwd);
  const existing = handles.get(path);
  if (existing) {
    return existing;
  }
  const db = openSqlite(env, cwd);
  applySchema(db);
  handles.set(path, db);
  return db;
}

export function closeDb(
  env: EnvLike = process.env,
  cwd: string = process.cwd(),
): void {
  const path = getSqlitePath(env, cwd);
  const db = handles.get(path);
  if (db) {
    db.close();
    handles.delete(path);
  }
}
