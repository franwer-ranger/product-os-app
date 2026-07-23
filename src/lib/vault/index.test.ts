import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildIndex, type FileContent } from "./index";

function doc(path: string, content: string): FileContent {
  return { path, blobSha: `sha-${path}`, content };
}

const files: FileContent[] = [
  doc(
    "01 Projects/demo/project.md",
    "---\nid: demo\ntype: project\ntitle: Demo\n---\n# Demo\n",
  ),
  doc(
    "01 Projects/demo/epics/E1.md",
    "---\nid: E1\ntype: epic\ntitle: Epic 1\n---\nVer [[project]].\n",
  ),
  doc(
    "01 Projects/demo/stories/S1.md",
    "---\nid: S1\ntype: story\nepic: E1\ndepends_on: [E1]\ntitle: Story 1\n---\nMira [[E1]] y [[definition-of-done]].\n",
  ),
  doc(
    "01 Projects/demo/stories/S2.md",
    "---\nid: S1\ntype: story\ntitle: Story 2 (id duplicado)\n---\n# body\n",
  ),
  doc(
    "01 Projects/demo/stories/S3.md",
    "---\nid: S3\ntype: story\ndepends_on: [GHOST]\ntitle: Story 3\n---\nEnlace [[does-not-exist]].\n",
  ),
  doc(
    "01 Projects/demo/stories/Sbad.md",
    "---\nid: S4\ntitle: roto\n", // unterminated frontmatter
  ),
];

const allPaths = [
  ...files.map((f) => f.path),
  "03 System/definition-of-done.md",
];

describe("buildIndex", () => {
  const { documents, diagnostics } = buildIndex({ files, allPaths });

  it("indexes every candidate document, even malformed ones", () => {
    assert.equal(documents.length, 6);
  });

  it("keeps healthy documents unaffected by broken siblings", () => {
    const s1 = documents.find((d) => d.path.endsWith("/S1.md"));
    assert.ok(s1);
    assert.equal(s1.docId, "S1");
    assert.equal(s1.type, "story");
    assert.equal(s1.epic, "E1");
    assert.equal(s1.project, "demo");
    assert.equal(s1.title, "Story 1");
  });

  it("flags a duplicate id with the offending path", () => {
    const dup = diagnostics.filter((d) => d.code === "duplicate-id");
    assert.equal(dup.length, 1);
    assert.ok(dup[0].path.endsWith("/S2.md"));
  });

  it("flags broken frontmatter and wikilink references", () => {
    const broken = diagnostics.filter((d) => d.code === "broken-reference");
    const messages = broken.map((d) => d.message).join("\n");
    assert.match(messages, /GHOST/);
    assert.match(messages, /does-not-exist/);
  });

  it("resolves wikilinks to any known file, including outside the projects tree", () => {
    const broken = diagnostics.filter(
      (d) => d.code === "broken-reference" && /definition-of-done|project|E1/.test(d.message),
    );
    assert.equal(broken.length, 0);
  });

  it("flags invalid frontmatter with the path", () => {
    const invalid = diagnostics.filter((d) => d.code === "invalid-frontmatter");
    assert.equal(invalid.length, 1);
    assert.ok(invalid[0].path.endsWith("/Sbad.md"));
  });
});
