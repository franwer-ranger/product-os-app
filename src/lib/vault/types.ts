/**
 * Shared vault domain types used by the parser, indexer and persistence.
 */

export type ArtifactType =
  | "project"
  | "roadmap"
  | "epic"
  | "story"
  | "spike"
  | "decision"
  | "context"
  | "unknown";

export interface IndexedDocument {
  path: string;
  type: ArtifactType;
  docId: string | null;
  title: string | null;
  status: string | null;
  priority: string | null;
  epic: string | null;
  project: string | null;
  blobSha: string;
  /** Additional parsed frontmatter kept for later navigation, not editing. */
  extra: Record<string, unknown>;
}

export type DiagnosticCode =
  | "invalid-frontmatter"
  | "duplicate-id"
  | "broken-reference"
  | "missing-field";

export type DiagnosticSeverity = "warning" | "error";

export interface Diagnostic {
  path: string;
  code: DiagnosticCode;
  message: string;
  severity: DiagnosticSeverity;
}

export interface VaultIndex {
  documents: IndexedDocument[];
  diagnostics: Diagnostic[];
}
