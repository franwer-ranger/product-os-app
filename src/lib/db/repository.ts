import type { DatabaseSync } from "node:sqlite";

import type {
  Diagnostic,
  IndexedDocument,
  VaultIndex,
} from "@/lib/vault/types";

/**
 * Typed accessors over the operational database. The stored PAT is only ever
 * read internally by the GitHub client; {@link getConnectionStatus} exposes
 * presence metadata but never the token itself.
 */

export interface StoredConnection {
  owner: string;
  repo: string;
  branch: string;
  encryptedPat: string;
  tokenAddedAt: string;
  indexedRevision: string | null;
  lastRefreshAt: string | null;
  lastStatus: RefreshStatus | null;
}

export interface ConnectionStatus {
  owner: string;
  repo: string;
  branch: string;
  hasToken: boolean;
  tokenAddedAt: string;
  indexedRevision: string | null;
  lastRefreshAt: string | null;
  lastStatus: RefreshStatus | null;
}

export interface RefreshStatus {
  state: "ok" | "error";
  code?: string;
  message?: string;
  at: string;
}

export interface SaveConnectionInput {
  owner: string;
  repo: string;
  branch: string;
  encryptedPat: string;
}

interface ConnectionRow {
  owner: string;
  repo: string;
  branch: string;
  encrypted_pat: string;
  token_added_at: string;
  indexed_revision: string | null;
  last_refresh_at: string | null;
  last_status: string | null;
}

function readConnectionRow(db: DatabaseSync): ConnectionRow | undefined {
  return db
    .prepare(
      `SELECT owner, repo, branch, encrypted_pat, token_added_at,
              indexed_revision, last_refresh_at, last_status
         FROM github_connection WHERE id = 1`,
    )
    .get() as ConnectionRow | undefined;
}

function parseStatus(raw: string | null): RefreshStatus | null {
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as RefreshStatus;
  } catch {
    return null;
  }
}

export function getConnection(db: DatabaseSync): StoredConnection | null {
  const row = readConnectionRow(db);
  if (!row) {
    return null;
  }
  return {
    owner: row.owner,
    repo: row.repo,
    branch: row.branch,
    encryptedPat: row.encrypted_pat,
    tokenAddedAt: row.token_added_at,
    indexedRevision: row.indexed_revision,
    lastRefreshAt: row.last_refresh_at,
    lastStatus: parseStatus(row.last_status),
  };
}

export function getConnectionStatus(db: DatabaseSync): ConnectionStatus | null {
  const connection = getConnection(db);
  if (!connection) {
    return null;
  }
  return {
    owner: connection.owner,
    repo: connection.repo,
    branch: connection.branch,
    hasToken: connection.encryptedPat.length > 0,
    tokenAddedAt: connection.tokenAddedAt,
    indexedRevision: connection.indexedRevision,
    lastRefreshAt: connection.lastRefreshAt,
    lastStatus: connection.lastStatus,
  };
}

/** Upserts the single connection row, preserving any prior indexed revision. */
export function saveConnection(
  db: DatabaseSync,
  input: SaveConnectionInput,
  now: string = new Date().toISOString(),
): void {
  db.prepare(
    `INSERT INTO github_connection (
        id, owner, repo, branch, encrypted_pat, token_added_at,
        created_at, updated_at
     ) VALUES (1, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
        owner = excluded.owner,
        repo = excluded.repo,
        branch = excluded.branch,
        encrypted_pat = excluded.encrypted_pat,
        token_added_at = excluded.token_added_at,
        updated_at = excluded.updated_at`,
  ).run(input.owner, input.repo, input.branch, input.encryptedPat, now, now, now);
}

export interface ReplaceIndexInput {
  revision: string;
  index: VaultIndex;
  status: RefreshStatus;
  connection?: SaveConnectionInput;
}

/**
 * Atomically replaces the operational index and, when supplied, its connection.
 * If any statement throws, the transaction rolls back and the last confirmed
 * connection, index and revision remain intact.
 */
export function replaceIndex(
  db: DatabaseSync,
  input: ReplaceIndexInput,
  now: string = new Date().toISOString(),
): void {
  const insertDoc = db.prepare(
    `INSERT INTO indexed_document (
        path, type, doc_id, title, status, priority, epic, project,
        blob_sha, revision, extra, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertDiag = db.prepare(
    `INSERT INTO index_diagnostic (
        path, code, message, severity, revision, created_at
     ) VALUES (?, ?, ?, ?, ?, ?)`,
  );

  db.exec("BEGIN IMMEDIATE");
  try {
    if (input.connection) {
      saveConnection(db, input.connection, now);
    }

    db.exec("DELETE FROM indexed_document");
    db.exec("DELETE FROM index_diagnostic");

    for (const doc of input.index.documents) {
      insertDoc.run(
        doc.path,
        doc.type,
        doc.docId,
        doc.title,
        doc.status,
        doc.priority,
        doc.epic,
        doc.project,
        doc.blobSha,
        input.revision,
        JSON.stringify(doc.extra ?? {}),
        now,
      );
    }
    for (const diag of input.index.diagnostics) {
      insertDiag.run(
        diag.path,
        diag.code,
        diag.message,
        diag.severity,
        input.revision,
        now,
      );
    }

    db.prepare(
      `UPDATE github_connection
          SET indexed_revision = ?, last_refresh_at = ?, last_status = ?,
              updated_at = ?
        WHERE id = 1`,
    ).run(input.revision, now, JSON.stringify(input.status), now);

    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/** Records a refresh outcome without touching the confirmed index. */
export function recordRefreshStatus(
  db: DatabaseSync,
  status: RefreshStatus,
  now: string = new Date().toISOString(),
): void {
  db.prepare(
    `UPDATE github_connection
        SET last_refresh_at = ?, last_status = ?, updated_at = ?
      WHERE id = 1`,
  ).run(now, JSON.stringify(status), now);
}

interface DocumentRow {
  path: string;
  type: string;
  doc_id: string | null;
  title: string | null;
  status: string | null;
  priority: string | null;
  epic: string | null;
  project: string | null;
  blob_sha: string;
  extra: string;
}

export function getDocuments(db: DatabaseSync): IndexedDocument[] {
  const rows = db
    .prepare(
      `SELECT path, type, doc_id, title, status, priority, epic, project,
              blob_sha, extra
         FROM indexed_document
        ORDER BY type, path`,
    )
    .all() as unknown as DocumentRow[];
  return rows.map((row) => ({
    path: row.path,
    type: row.type as IndexedDocument["type"],
    docId: row.doc_id,
    title: row.title,
    status: row.status,
    priority: row.priority,
    epic: row.epic,
    project: row.project,
    blobSha: row.blob_sha,
    extra: safeParseExtra(row.extra),
  }));
}

function safeParseExtra(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

interface DiagnosticRow {
  path: string;
  code: string;
  message: string;
  severity: string;
}

export function getDiagnostics(db: DatabaseSync): Diagnostic[] {
  const rows = db
    .prepare(
      `SELECT path, code, message, severity
         FROM index_diagnostic
        ORDER BY severity DESC, path`,
    )
    .all() as unknown as DiagnosticRow[];
  return rows.map((row) => ({
    path: row.path,
    code: row.code as Diagnostic["code"],
    message: row.message,
    severity: row.severity as Diagnostic["severity"],
  }));
}

export function countDocuments(db: DatabaseSync): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM indexed_document")
    .get() as { n: number };
  return row.n;
}
