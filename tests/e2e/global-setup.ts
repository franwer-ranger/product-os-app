import { mkdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { encryptSecret } from "../../src/lib/crypto";
import { getDb } from "../../src/lib/db/connection";
import {
  replaceIndex,
  saveConnection,
} from "../../src/lib/db/repository";
import type { IndexedDocument } from "../../src/lib/vault/types";
import { E2E_ENV } from "../../playwright.config";

const dbPath = resolve(process.cwd(), E2E_ENV.SQLITE_PATH);

export default function globalSetup() {
  mkdirSync(dirname(dbPath), { recursive: true });
  rmSync(dbPath, { force: true });
  const env = { SQLITE_PATH: dbPath };
  const db = getDb(env, process.cwd());
  saveConnection(
    db,
    {
      owner: "fixture",
      repo: "product-os",
      branch: "main",
      encryptedPat: encryptSecret("fixture-only", E2E_ENV),
    },
    "2026-07-23T10:00:00.000Z",
  );
  replaceIndex(
    db,
    {
      revision: "fixture-revision-001",
      index: {
        documents: fixtureDocuments(),
        diagnostics: [],
      },
      status: { state: "ok", at: "2026-07-23T10:00:00.000Z" },
    },
    "2026-07-23T10:00:00.000Z",
  );
}

function fixtureDocuments(): IndexedDocument[] {
  const project = (
    slug: string,
    title: string,
  ): IndexedDocument => ({
    path: `01 Projects/${slug}/project.md`,
    type: "project",
    docId: slug,
    title,
    status: "discovery",
    priority: null,
    epic: null,
    project: slug,
    blobSha: `blob-${slug}`,
    extra: { id: slug, type: "project", repository: slug },
  });
  const epic: IndexedDocument = {
    path: "01 Projects/all-states/epics/DEMO-EPIC-001.md",
    type: "epic",
    docId: "DEMO-EPIC-001",
    title: "Board responsive",
    status: "in-progress",
    priority: "high",
    epic: null,
    project: "all-states",
    blobSha: "blob-epic",
    extra: { id: "DEMO-EPIC-001", type: "epic" },
  };
  const statuses = [
    "inbox",
    "backlog",
    "refining",
    "ready",
    "in-progress",
    "review",
    "done",
    "cancelled",
  ];
  const stories = statuses.map(
    (status, index): IndexedDocument => ({
      path: `01 Projects/all-states/stories/DEMO-00${index + 1}-${status}.md`,
      type: "story",
      docId: `DEMO-00${index + 1}`,
      title:
        index === 2
          ? "Una story con un título deliberadamente largo para comprobar el ajuste responsive"
          : `Story en ${status}`,
      status,
      priority: index === 0 ? "critical" : index < 4 ? "high" : "medium",
      epic: "DEMO-EPIC-001",
      project: "all-states",
      blobSha: `blob-story-${index + 1}`,
      extra: {
        id: `DEMO-00${index + 1}`,
        type: "story",
        project: "all-states",
        epic: "DEMO-EPIC-001",
        depends_on: index === 0 ? [] : ["DEMO-001"],
        blocks: [],
        labels: ["responsive"],
      },
    }),
  );
  return [
    project("all-states", "Proyecto con todos los estados"),
    project("empty-project", "Proyecto sin stories"),
    epic,
    ...stories,
  ];
}
