import type { DatabaseSync } from "node:sqlite";

/**
 * Operational schema (ADR-004). SQLite holds only configuration and index
 * bookkeeping — never the canonical Markdown as an editable source of truth.
 * All statements are idempotent so opening a database is enough to migrate it.
 */
export function applySchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS github_connection (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      owner TEXT NOT NULL,
      repo TEXT NOT NULL,
      branch TEXT NOT NULL,
      encrypted_pat TEXT NOT NULL,
      token_added_at TEXT NOT NULL,
      indexed_revision TEXT,
      last_refresh_at TEXT,
      last_status TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS indexed_document (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      path TEXT NOT NULL,
      type TEXT NOT NULL,
      doc_id TEXT,
      title TEXT,
      status TEXT,
      priority TEXT,
      epic TEXT,
      project TEXT,
      blob_sha TEXT NOT NULL,
      revision TEXT NOT NULL,
      extra TEXT NOT NULL DEFAULT '{}',
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_document_type ON indexed_document (type);
    CREATE INDEX IF NOT EXISTS idx_document_project ON indexed_document (project);

    CREATE TABLE IF NOT EXISTS index_diagnostic (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      path TEXT NOT NULL,
      code TEXT NOT NULL,
      message TEXT NOT NULL,
      severity TEXT NOT NULL,
      revision TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
}
