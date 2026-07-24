import {
  fieldsFromFrontmatter,
  getReadinessChecks,
  WORKFLOW_STATUSES,
  type StoryDraft,
  type WorkflowStatus,
} from "@/lib/vault/story";
import type {
  RelatedArtifact,
  StoryDetailResponse,
  StorySummary,
} from "@/lib/vault/ui-types";
import { parseFrontmatter } from "@/lib/vault/frontmatter";
import type { Diagnostic, IndexedDocument } from "@/lib/vault/types";

export function toStorySummary(
  document: IndexedDocument,
  diagnostics: Diagnostic[],
): StorySummary {
  const documentDiagnostics = diagnostics.filter(
    (diagnostic) => diagnostic.path === document.path,
  );
  const status = isWorkflowStatus(document.status)
    ? document.status
    : "inbox";
  if (!isWorkflowStatus(document.status)) {
    documentDiagnostics.push({
      path: document.path,
      code: "missing-field",
      message: `El status "${document.status ?? ""}" no es canónico; la card se muestra en inbox.`,
      severity: "error",
    });
  }
  return {
    id: document.docId ?? basename(document.path),
    title: document.title ?? "Story sin título",
    status,
    priority: document.priority ?? "—",
    epic: stringValue(document.extra.epic) || "—",
    dependsOn: stringArray(document.extra.depends_on),
    blocks: stringArray(document.extra.blocks),
    labels: stringArray(document.extra.labels),
    path: document.path,
    blobSha: document.blobSha,
    diagnostics: documentDiagnostics,
  };
}

export function buildStoryDetail(
  document: IndexedDocument,
  content: string,
  revision: string,
  documents: IndexedDocument[],
  diagnostics: Diagnostic[],
): StoryDetailResponse {
  const parsed = parseFrontmatter(content);
  const fields = fieldsFromFrontmatter(parsed.data);
  const story = toStorySummary(document, diagnostics);
  const documentDiagnostics = diagnostics.filter(
    (diagnostic) => diagnostic.path === document.path,
  );
  const structuralErrors = parsed.errors.map(
    (error) => `${error.message} (línea ${error.line})`,
  );
  if (!parsed.hasFrontmatter) {
    structuralErrors.push("El documento no contiene frontmatter.");
  }
  const draft: StoryDraft = { ...fields, body: parsed.body };
  return {
    story,
    fields,
    body: parsed.body,
    rawFrontmatter: frontmatterSlice(content),
    raw: content,
    revision,
    structuralErrors,
    diagnostics: documentDiagnostics,
    related: resolveRelated(document, parsed.body, documents),
    readiness: getReadinessChecks(draft),
  };
}

function resolveRelated(
  source: IndexedDocument,
  body: string,
  documents: IndexedDocument[],
): RelatedArtifact[] {
  const refs = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value === "string" && value.trim()) {
      refs.add(value.trim());
    }
  };
  add(source.extra.epic);
  for (const value of [
    ...stringArray(source.extra.depends_on),
    ...stringArray(source.extra.blocks),
  ]) {
    add(value);
  }
  for (const match of body.matchAll(/\[\[([^\]]+)\]\]/g)) {
    const target = match[1].split("|")[0].split("#")[0].trim();
    add(target.split("/").pop()?.replace(/\.md$/, "") ?? target);
  }

  return [...refs].map((reference) => {
    const target = documents.find(
      (document) =>
        document.docId === reference || basename(document.path) === reference,
    );
    if (!target) {
      return {
        id: reference,
        title: reference,
        type: "unknown",
        href: "#",
        broken: true,
      };
    }
    const project = target.project ?? source.project ?? "";
    const id = target.docId ?? basename(target.path);
    return {
      id,
      title: target.title ?? id,
      type: target.type,
      href:
        target.type === "story"
          ? `/projects/${encodeURIComponent(project)}/stories/${encodeURIComponent(id)}`
          : `/projects/${encodeURIComponent(project)}/artifacts/${encodeURIComponent(id)}`,
      broken: false,
    };
  });
}

function frontmatterSlice(content: string): string {
  const normalized = content.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  if (lines[0]?.trim() !== "---") {
    return "";
  }
  const close = lines.findIndex(
    (line, index) => index > 0 && line.trim() === "---",
  );
  return close === -1 ? normalized : lines.slice(0, close + 1).join("\n");
}

function isWorkflowStatus(value: string | null): value is WorkflowStatus {
  return (
    typeof value === "string" &&
    WORKFLOW_STATUSES.includes(value as WorkflowStatus)
  );
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function basename(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.md$/, "");
}
