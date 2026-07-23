import {
  classifyByPath,
  isKnownType,
  isVaultCandidate,
  projectSlug,
} from "@/lib/vault/classify";
import { parseFrontmatter } from "@/lib/vault/frontmatter";
import type {
  Diagnostic,
  IndexedDocument,
  VaultIndex,
} from "@/lib/vault/types";

export interface FileContent {
  path: string;
  blobSha: string;
  content: string;
}

export interface BuildIndexInput {
  /** Candidate Product OS markdown files with their decoded content. */
  files: FileContent[];
  /** Every markdown path in the tree, used to resolve references. */
  allPaths: string[];
}

/**
 * Builds the operational index from vault files. Valid documents are always
 * indexed; malformed frontmatter, duplicate ids and broken references produce
 * diagnostics (with the offending path) without blocking healthy siblings.
 */
export function buildIndex(input: BuildIndexInput): VaultIndex {
  const documents: IndexedDocument[] = [];
  const diagnostics: Diagnostic[] = [];

  const knownBasenames = new Set<string>(
    input.allPaths.map((p) => basenameNoExt(p)),
  );

  // First pass: parse and build documents + collect ids for reference checks.
  interface Parsed {
    file: FileContent;
    data: Record<string, unknown>;
    body: string;
  }
  const parsed: Parsed[] = [];
  const idToPath = new Map<string, string>();

  for (const file of input.files) {
    if (!isVaultCandidate(file.path)) {
      continue;
    }
    const fm = parseFrontmatter(file.content);
    for (const error of fm.errors) {
      diagnostics.push({
        path: file.path,
        code: "invalid-frontmatter",
        message: `${error.message} (línea ${error.line})`,
        severity: "error",
      });
    }

    const data = fm.data as Record<string, unknown>;
    parsed.push({ file, data, body: fm.body });

    const docId = asString(data.id);
    if (docId) {
      if (idToPath.has(docId)) {
        diagnostics.push({
          path: file.path,
          code: "duplicate-id",
          message: `El id "${docId}" ya está definido en ${idToPath.get(docId)}.`,
          severity: "error",
        });
      } else {
        idToPath.set(docId, file.path);
      }
    }

    const type = isKnownType(data.type) ? data.type : classifyByPath(file.path);
    documents.push({
      path: file.path,
      type,
      docId: docId ?? null,
      title: asString(data.title) ?? firstHeading(fm.body),
      status: asString(data.status),
      priority: asString(data.priority),
      epic: asString(data.epic),
      project: asString(data.project) ?? projectSlug(file.path),
      blobSha: file.blobSha,
      extra: data,
    });
  }

  const knownIds = new Set(idToPath.keys());

  // Second pass: reference integrity.
  for (const { file, data, body } of parsed) {
    checkFrontmatterRefs(file.path, data, knownIds, diagnostics);
    checkWikilinks(file.path, body, knownIds, knownBasenames, diagnostics);
  }

  return { documents, diagnostics };
}

function checkFrontmatterRefs(
  path: string,
  data: Record<string, unknown>,
  knownIds: Set<string>,
  diagnostics: Diagnostic[],
): void {
  const single = asString(data.epic);
  if (single && !knownIds.has(single)) {
    diagnostics.push(brokenRef(path, single, "epic"));
  }
  for (const field of ["depends_on", "blocks"] as const) {
    for (const ref of asStringArray(data[field])) {
      if (!knownIds.has(ref)) {
        diagnostics.push(brokenRef(path, ref, field));
      }
    }
  }
}

const WIKILINK = /\[\[([^\]]+)\]\]/g;

function checkWikilinks(
  path: string,
  body: string,
  knownIds: Set<string>,
  knownBasenames: Set<string>,
  diagnostics: Diagnostic[],
): void {
  const reported = new Set<string>();
  for (const match of body.matchAll(WIKILINK)) {
    const target = normalizeWikilink(match[1]);
    if (target === "" || reported.has(target)) {
      continue;
    }
    reported.add(target);
    if (!knownIds.has(target) && !knownBasenames.has(target)) {
      diagnostics.push({
        path,
        code: "broken-reference",
        message: `Enlace roto: [[${match[1]}]] no resuelve a ningún documento conocido.`,
        severity: "warning",
      });
    }
  }
}

function normalizeWikilink(raw: string): string {
  // Drop alias ("target|alias") and anchor ("target#section").
  let target = raw.split("|")[0].split("#")[0].trim();
  // Keep only the final path segment and strip the extension.
  target = target.split("/").pop() ?? target;
  return target.replace(/\.md$/, "");
}

function brokenRef(
  path: string,
  ref: string,
  field: string,
): Diagnostic {
  return {
    path,
    code: "broken-reference",
    message: `Referencia rota: "${ref}" en ${field} no existe en el vault.`,
    severity: "warning",
  };
}

function basenameNoExt(path: string): string {
  const base = path.split("/").pop() ?? path;
  return base.replace(/\.md$/, "");
}

function firstHeading(body: string): string | null {
  for (const line of body.split("\n")) {
    const match = /^#\s+(.+)$/.exec(line.trim());
    if (match) {
      return match[1].trim();
    }
  }
  return null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string");
}
