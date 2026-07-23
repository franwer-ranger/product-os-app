import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { IndexedDocument } from "@/lib/vault/types";
import {
  createStoryFromTemplate,
  getReadinessChecks,
  storyPath,
  updateStoryDocument,
  updateStoryStatus,
  validateStoryDraft,
  type StoryDraft,
} from "./story";

const original = [
  "---",
  "id: POA-002",
  "type: story",
  "project: product-os-app",
  "epic: POA-EPIC-001",
  "title: Título original",
  "status: in-progress",
  "priority: high",
  "size: large",
  "uncertainty: low",
  "depends_on: [POA-001]",
  "blocks: []",
  "labels: [board, mobile]",
  "custom_extension: conservar exactamente",
  "implementation:",
  "  branch: feature/existing",
  "  commit:",
  "  pull_request:",
  "---",
  "",
  "# Título original",
  "",
  "Texto sin modificar.",
  "",
].join("\n");

const draft: StoryDraft = {
  id: "POA-002",
  project: "product-os-app",
  epic: "POA-EPIC-001",
  title: "Título editado: seguro",
  status: "review",
  priority: "critical",
  size: "large",
  uncertainty: "low",
  depends_on: ["POA-001"],
  blocks: ["POA-009"],
  labels: ["board", "mobile"],
  target_repository: "product-os-app",
  body: "# Título editado\n\nCuerpo nuevo.\n",
};

function indexed(
  id: string,
  type: IndexedDocument["type"],
  project = "product-os-app",
): IndexedDocument {
  return {
    path: `01 Projects/${project}/${type}s/${id}.md`,
    type,
    docId: id,
    title: id,
    status: "backlog",
    priority: "medium",
    epic: null,
    project,
    blobSha: `sha-${id}`,
    extra: { id },
  };
}

describe("story Markdown mutations", () => {
  it("changes only the status line for a board movement", () => {
    const next = updateStoryStatus(original, "review");
    assert.equal(
      next,
      original.replace("status: in-progress", "status: review"),
    );
  });

  it("preserves unknown fields and nested mappings while editing", () => {
    const next = updateStoryDocument(original, draft);
    assert.match(next, /custom_extension: conservar exactamente/);
    assert.match(next, /implementation:\n  branch: feature\/existing\n  commit:/);
    assert.match(next, /title: "Título editado: seguro"/);
    assert.match(next, /blocks: \[POA-009\]/);
    assert.match(next, /# Título editado\n\nCuerpo nuevo\./);
  });

  it("creates from the connected template and follows the filename convention", () => {
    const template = [
      "---",
      "id:",
      "type: story",
      "project:",
      "epic:",
      "title:",
      "status: backlog",
      "priority: medium",
      "size:",
      "uncertainty:",
      "created:",
      "updated:",
      "depends_on: []",
      "blocks: []",
      "labels: []",
      "target_repository:",
      "custom_template_field: keep",
      "---",
      "# Título",
      "",
    ].join("\n");
    const content = createStoryFromTemplate(
      template,
      draft,
      "2026-07-23",
      "product-os-app",
    );
    assert.match(content, /id: POA-002/);
    assert.match(content, /created: 2026-07-23/);
    assert.match(content, /custom_template_field: keep/);
    assert.equal(
      storyPath("product-os-app", "POA-002", "Título editado: seguro"),
      "01 Projects/product-os-app/stories/POA-002-titulo-editado-seguro.md",
    );
  });
});

describe("story validation", () => {
  const documents = [
    indexed("POA-001", "story"),
    indexed("POA-EPIC-001", "epic"),
  ];

  it("rejects duplicate IDs, missing epics and broken references", () => {
    const issues = validateStoryDraft(
      {
        ...draft,
        id: "POA-001",
        epic: "MISSING-EPIC",
        depends_on: ["MISSING-STORY"],
      },
      documents,
    );
    assert.match(
      issues.map((issue) => issue.message).join("\n"),
      /ya existe|no existe/,
    );
    assert.ok(issues.some((issue) => issue.field === "epic"));
    assert.ok(issues.some((issue) => issue.field === "depends_on"));
  });

  it("shows every Definition of Ready condition and blocks placeholders", () => {
    const placeholder = {
      ...draft,
      status: "ready" as const,
      body: [
        "## Problema",
        "",
        "## Historia de usuario",
        "Como...",
        "## Resultado esperado",
        "",
        "## Criterios de aceptación",
        "",
        "## Fuera de alcance",
        "-",
        "## Preguntas abiertas",
        "-",
        "## Dependencias",
        "-",
        "## Casos límite",
        "-",
        "## Restricciones",
        "-",
        "## Validación",
        "-",
      ].join("\n"),
    };
    const checks = getReadinessChecks(placeholder);
    assert.equal(checks.length, 13);
    assert.ok(checks.some((check) => !check.satisfied));
    assert.ok(
      validateStoryDraft(placeholder, documents).some(
        (issue) => issue.field === "status" && issue.message.startsWith("DoR:"),
      ),
    );
  });
});
