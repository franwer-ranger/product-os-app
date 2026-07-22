import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const DEFAULT_SQLITE_PATH = "data/product-os.sqlite";

export type EnvLike = Record<string, string | undefined>;

/**
 * Resolves the operational SQLite path from SQLITE_PATH.
 * Relative paths are resolved from the process working directory.
 */
export function getSqlitePath(
  env: EnvLike = process.env,
  cwd: string = process.cwd(),
): string {
  const configured = env.SQLITE_PATH?.trim();
  const path = configured && configured.length > 0 ? configured : DEFAULT_SQLITE_PATH;
  return isAbsolute(path) ? path : resolve(cwd, path);
}

/**
 * Opens (and creates if needed) the operational SQLite database.
 * No domain schema yet — only a connectivity/bootstrap check.
 */
export function openSqlite(
  env: EnvLike = process.env,
  cwd: string = process.cwd(),
): DatabaseSync {
  const path = getSqlitePath(env, cwd);
  mkdirSync(dirname(path), { recursive: true });
  return new DatabaseSync(path);
}

export type SqlitePingResult =
  | { ok: true; path: string }
  | { ok: false; path: string; error: string };

export function pingSqlite(
  env: EnvLike = process.env,
  cwd: string = process.cwd(),
): SqlitePingResult {
  const path = getSqlitePath(env, cwd);
  let db: DatabaseSync | undefined;

  try {
    db = openSqlite(env, cwd);
    db.prepare("select 1 as ok").get();
    return { ok: true, path };
  } catch (error) {
    return {
      ok: false,
      path,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    db?.close();
  }
}
