import { decryptSecret } from "@/lib/crypto";
import { getDb } from "@/lib/db/connection";
import {
  getConnection,
  getDiagnostics,
  getDocuments,
  type StoredConnection,
} from "@/lib/db/repository";
import { instanceGitHubClient } from "@/lib/github/factory";
import type { GitHubClient } from "@/lib/github/client";
import type { Diagnostic, IndexedDocument } from "@/lib/vault/types";

export interface ConnectedVault {
  connection: StoredConnection;
  client: GitHubClient;
  documents: IndexedDocument[];
  diagnostics: Diagnostic[];
}

export function getConnectedVault(): ConnectedVault | null {
  const db = getDb();
  const connection = getConnection(db);
  if (!connection) {
    return null;
  }
  const client = instanceGitHubClient(decryptSecret(connection.encryptedPat));
  return {
    connection,
    client,
    documents: getDocuments(db),
    diagnostics: getDiagnostics(db),
  };
}

export function findProjectDocument(
  documents: IndexedDocument[],
  project: string,
): IndexedDocument | undefined {
  return documents.find(
    (document) =>
      document.type === "project" &&
      (document.project === project ||
        document.docId === project ||
        document.path.startsWith(`01 Projects/${project}/`)),
  );
}

export function findStoryDocument(
  documents: IndexedDocument[],
  project: string,
  storyId: string,
): IndexedDocument | undefined {
  return documents.find(
    (document) =>
      document.type === "story" &&
      document.project === project &&
      document.docId === storyId,
  );
}

export function findArtifactDocument(
  documents: IndexedDocument[],
  project: string,
  artifactId: string,
): IndexedDocument | undefined {
  return documents.find(
    (document) =>
      document.project === project &&
      (document.docId === artifactId ||
        basename(document.path) === artifactId),
  );
}

function basename(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.md$/, "");
}
