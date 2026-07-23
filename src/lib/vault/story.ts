import { parseFrontmatter, type FrontmatterValue } from "@/lib/vault/frontmatter";
import type { IndexedDocument } from "@/lib/vault/types";

export const WORKFLOW_STATUSES = [
  "inbox",
  "backlog",
  "refining",
  "ready",
  "in-progress",
  "review",
  "done",
  "cancelled",
] as const;

export const PRIORITIES = ["low", "medium", "high", "critical"] as const;
export const STORY_SIZES = ["small", "medium", "large"] as const;
export const UNCERTAINTIES = ["low", "medium", "high"] as const;

export type WorkflowStatus = (typeof WORKFLOW_STATUSES)[number];
export type StoryPriority = (typeof PRIORITIES)[number];
export type StorySize = (typeof STORY_SIZES)[number];
export type StoryUncertainty = (typeof UNCERTAINTIES)[number];

export interface StoryFields {
  id: string;
  project: string;
  epic: string;
  title: string;
  status: WorkflowStatus;
  priority: StoryPriority;
  size: StorySize | "";
  uncertainty: StoryUncertainty | "";
  depends_on: string[];
  blocks: string[];
  labels: string[];
  target_repository: string;
}

export interface StoryDraft extends StoryFields {
  body: string;
}

export interface ValidationIssue {
  field: string;
  message: string;
}

export interface ReadinessCheck {
  id: string;
  label: string;
  satisfied: boolean;
}

const EDITABLE_KEYS = [
  "title",
  "status",
  "priority",
  "size",
  "uncertainty",
  "epic",
  "depends_on",
  "blocks",
  "labels",
] as const;

const LIST_KEYS = new Set(["depends_on", "blocks", "labels"]);

export function fieldsFromFrontmatter(
  data: Record<string, FrontmatterValue>,
): StoryFields {
  return {
    id: asString(data.id),
    project: asString(data.project),
    epic: asString(data.epic),
    title: asString(data.title),
    status: asEnum(data.status, WORKFLOW_STATUSES, "backlog"),
    priority: asEnum(data.priority, PRIORITIES, "medium"),
    size: asOptionalEnum(data.size, STORY_SIZES),
    uncertainty: asOptionalEnum(data.uncertainty, UNCERTAINTIES),
    depends_on: asStringArray(data.depends_on),
    blocks: asStringArray(data.blocks),
    labels: asStringArray(data.labels),
    target_repository: asString(data.target_repository),
  };
}

/**
 * Replaces only the status scalar in existing Markdown. Every other byte is
 * retained, including unknown fields, comments and body formatting.
 */
export function updateStoryStatus(
  content: string,
  status: WorkflowStatus,
): string {
  return patchStoryDocument(content, { status });
}

/**
 * Applies the editable fields and full body while retaining unedited and
 * unknown frontmatter keys. Existing scalar formatting is retained whenever a
 * value did not change.
 */
export function updateStoryDocument(
  content: string,
  draft: StoryDraft,
): string {
  const updates: Record<string, string | string[]> = {};
  for (const key of EDITABLE_KEYS) {
    updates[key] = draft[key];
  }
  return patchStoryDocument(content, updates, draft.body);
}

export function createStoryFromTemplate(
  template: string,
  draft: StoryDraft,
  today: string,
  targetRepository: string,
): string {
  const withIdentity = patchStoryDocument(template, {
    id: draft.id,
    type: "story",
    project: draft.project,
    target_repository: targetRepository,
    created: today,
    updated: today,
  });
  return updateStoryDocument(withIdentity, draft);
}

export function storyPath(
  project: string,
  id: string,
  title: string,
): string {
  const slug = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 72);
  return `01 Projects/${project}/stories/${id}-${slug || "story"}.md`;
}

export function validateStoryDraft(
  draft: StoryDraft,
  documents: IndexedDocument[],
  currentId?: string,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const id = draft.id.trim();
  const project = draft.project.trim();

  if (!project) {
    issues.push({ field: "project", message: "El proyecto es obligatorio." });
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(id)) {
    issues.push({
      field: "id",
      message: "El ID debe usar letras, números y guiones.",
    });
  }
  if (
    documents.some(
      (document) => document.docId === id && document.docId !== currentId,
    )
  ) {
    issues.push({ field: "id", message: `El ID "${id}" ya existe.` });
  }
  if (!draft.title.trim()) {
    issues.push({ field: "title", message: "El título es obligatorio." });
  }
  if (!WORKFLOW_STATUSES.includes(draft.status)) {
    issues.push({ field: "status", message: "El estado no es canónico." });
  }
  if (!PRIORITIES.includes(draft.priority)) {
    issues.push({ field: "priority", message: "La prioridad no es válida." });
  }
  if (draft.size && !STORY_SIZES.includes(draft.size)) {
    issues.push({ field: "size", message: "El tamaño no es válido." });
  }
  if (draft.uncertainty && !UNCERTAINTIES.includes(draft.uncertainty)) {
    issues.push({
      field: "uncertainty",
      message: "La incertidumbre no es válida.",
    });
  }

  const epic = documents.find(
    (document) =>
      document.type === "epic" &&
      document.docId === draft.epic &&
      document.project === project,
  );
  if (!draft.epic.trim()) {
    issues.push({ field: "epic", message: "El epic es obligatorio." });
  } else if (!epic) {
    issues.push({
      field: "epic",
      message: `El epic "${draft.epic}" no existe en este proyecto.`,
    });
  }

  const knownIds = new Set(
    documents
      .map((document) => document.docId)
      .filter((value): value is string => Boolean(value)),
  );
  for (const field of ["depends_on", "blocks"] as const) {
    for (const reference of draft[field]) {
      if (!knownIds.has(reference)) {
        issues.push({
          field,
          message: `La referencia "${reference}" no existe en el vault.`,
        });
      }
    }
  }

  if (draft.status === "ready") {
    for (const check of getReadinessChecks(draft)) {
      if (!check.satisfied) {
        issues.push({ field: "status", message: `DoR: ${check.label}` });
      }
    }
  }
  return issues;
}

export function getReadinessChecks(draft: StoryDraft): ReadinessCheck[] {
  const problem = section(draft.body, "Problema");
  const userStory = section(draft.body, "Historia de usuario");
  const questions = section(draft.body, "Preguntas abiertas");
  const references = section(draft.body, "Referencias");

  return [
    check("problem", "Explica el problema o necesidad", substantive(problem)),
    check(
      "beneficiary",
      "Identifica quién se beneficia",
      substantive(userStory) && /\bcomo\b/i.test(userStory),
    ),
    check(
      "outcome",
      "Define un resultado observable",
      substantive(section(draft.body, "Resultado esperado")),
    ),
    check(
      "acceptance",
      "Incluye criterios de aceptación verificables",
      substantive(section(draft.body, "Criterios de aceptación")),
    ),
    check(
      "out-of-scope",
      "Define lo que queda fuera de alcance",
      substantive(section(draft.body, "Fuera de alcance")),
    ),
    check(
      "decisions",
      "No contiene decisiones de producto pendientes",
      noOpenQuestions(questions),
    ),
    check(
      "dependencies",
      "Identifica dependencias conocidas",
      hasSection(draft.body, "Dependencias"),
    ),
    check(
      "edge-cases",
      "Considera casos límite relevantes",
      substantive(section(draft.body, "Casos límite")),
    ),
    check(
      "size",
      "Tiene un tamaño definido para una ejecución",
      STORY_SIZES.includes(draft.size as StorySize),
    ),
    check(
      "autonomy",
      "Puede comenzar sin aclaraciones de negocio",
      noOpenQuestions(questions),
    ),
    check(
      "constraints",
      "Indica o enlaza restricciones técnicas",
      substantive(section(draft.body, "Restricciones")) ||
        /\[\[.+\]\]/.test(references),
    ),
    check(
      "validation",
      "Define cómo validar el resultado",
      substantive(section(draft.body, "Validación")),
    ),
    check(
      "repository",
      "Proyecto, epic y referencias principales están resueltos",
      Boolean(
        draft.project.trim() &&
          draft.epic.trim() &&
          draft.target_repository.trim(),
      ),
    ),
  ];
}

function patchStoryDocument(
  content: string,
  updates: Record<string, string | string[]>,
  body?: string,
): string {
  const normalized = content.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  if (lines[0]?.trim() !== "---") {
    throw new Error("El documento no contiene frontmatter.");
  }
  const closeIndex = lines.findIndex(
    (line, index) => index > 0 && line.trim() === "---",
  );
  if (closeIndex === -1) {
    throw new Error("El frontmatter no está cerrado.");
  }

  const parsed = parseFrontmatter(normalized);
  const current = parsed.data;
  const remaining = new Map(Object.entries(updates));

  for (let index = 1; index < closeIndex; index += 1) {
    if (/^\s/.test(lines[index])) {
      continue;
    }
    const match = /^([A-Za-z0-9_][\w-]*):(.*)$/.exec(lines[index]);
    if (!match || !remaining.has(match[1])) {
      continue;
    }
    const key = match[1];
    const next = remaining.get(key)!;
    if (!frontmatterValueEquals(current[key], next)) {
      lines[index] = `${key}: ${serializeValue(next, LIST_KEYS.has(key))}`;
    }
    remaining.delete(key);
  }

  const insertions = [...remaining.entries()].map(
    ([key, value]) => `${key}: ${serializeValue(value, LIST_KEYS.has(key))}`,
  );
  lines.splice(closeIndex, 0, ...insertions);
  const nextCloseIndex = closeIndex + insertions.length;
  if (body !== undefined) {
    lines.splice(nextCloseIndex + 1, lines.length, normalizeBody(body));
  }
  return lines.join("\n");
}

function serializeValue(value: string | string[], list: boolean): string {
  if (list) {
    const values = Array.isArray(value) ? value : splitList(value);
    return `[${values.map(serializeScalar).join(", ")}]`;
  }
  return serializeScalar(Array.isArray(value) ? value.join(", ") : value);
}

function serializeScalar(value: string): string {
  const trimmed = value.trim();
  if (trimmed === "") {
    return "";
  }
  if (
    /^[A-Za-z0-9][A-Za-z0-9 _./@()-]*$/.test(trimmed) &&
    !/^(null|true|false|yes|no|~)$/i.test(trimmed)
  ) {
    return trimmed;
  }
  return JSON.stringify(trimmed);
}

function normalizeBody(body: string): string {
  return body.replace(/\r\n/g, "\n").replace(/^\n/, "");
}

function frontmatterValueEquals(
  current: FrontmatterValue | undefined,
  next: string | string[],
): boolean {
  if (Array.isArray(next)) {
    return (
      Array.isArray(current) &&
      current.length === next.length &&
      current.every((value, index) => value === next[index])
    );
  }
  return (current ?? "") === next;
}

function splitList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function section(body: string, title: string): string {
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = new RegExp(
    `^##\\s+${escaped}\\s*$([\\s\\S]*?)(?=^##\\s+|(?![\\s\\S]))`,
    "im",
  ).exec(body);
  return match?.[1]?.trim() ?? "";
}

function hasSection(body: string, title: string): boolean {
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^##\\s+${escaped}\\s*$`, "im").test(body);
}

function substantive(value: string): boolean {
  const normalized = value
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^[\s>*-]+/gm, "")
    .trim();
  if (!normalized) {
    return false;
  }
  return !/^(como|quiero|para|dado que|cuando|entonces|ninguna?)\.{0,3}$/i.test(
    normalized.replace(/\s+/g, " "),
  );
}

function noOpenQuestions(value: string): boolean {
  return /^(?:[-*]\s*)?(?:ningun[ao]s?|no hay|sin preguntas)[.!]?\s*$/i.test(
    value.trim(),
  );
}

function check(
  id: string,
  label: string,
  satisfied: boolean,
): ReadinessCheck {
  return { id, label, satisfied };
}

function asString(value: FrontmatterValue | undefined): string {
  return typeof value === "string" ? value : "";
}

function asStringArray(value: FrontmatterValue | undefined): string[] {
  return Array.isArray(value) ? value : [];
}

function asEnum<const T extends readonly string[]>(
  value: FrontmatterValue | undefined,
  allowed: T,
  fallback: T[number],
): T[number] {
  return typeof value === "string" && allowed.includes(value)
    ? value
    : fallback;
}

function asOptionalEnum<const T extends readonly string[]>(
  value: FrontmatterValue | undefined,
  allowed: T,
): T[number] | "" {
  return typeof value === "string" && allowed.includes(value) ? value : "";
}
