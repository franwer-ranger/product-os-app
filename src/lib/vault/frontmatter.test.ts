import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseFrontmatter } from "./frontmatter";

describe("parseFrontmatter", () => {
  it("parses scalars, flow arrays and empty lists", () => {
    const { data, errors, body } = parseFrontmatter(
      [
        "---",
        "id: POA-001",
        "type: story",
        "depends_on: [POA-SPIKE-001]",
        "blocks: [POA-002, POA-003]",
        "labels: []",
        "title: Conectar vault",
        "---",
        "# Cuerpo",
        "",
      ].join("\n"),
    );
    assert.deepEqual(errors, []);
    assert.equal(data.id, "POA-001");
    assert.deepEqual(data.depends_on, ["POA-SPIKE-001"]);
    assert.deepEqual(data.blocks, ["POA-002", "POA-003"]);
    assert.deepEqual(data.labels, []);
    assert.equal(body.trim(), "# Cuerpo");
  });

  it("parses a one-level nested mapping", () => {
    const { data, errors } = parseFrontmatter(
      [
        "---",
        "id: POA-001",
        "implementation:",
        "  branch:",
        "  commit: abc123",
        "  pull_request:",
        "---",
        "",
      ].join("\n"),
    );
    assert.deepEqual(errors, []);
    assert.deepEqual(data.implementation, {
      branch: null,
      commit: "abc123",
      pull_request: null,
    });
  });

  it("treats a document without frontmatter as bodied but not erroring", () => {
    const result = parseFrontmatter("# Solo cuerpo\n");
    assert.equal(result.hasFrontmatter, false);
    assert.deepEqual(result.errors, []);
  });

  it("reports an unterminated fence", () => {
    const { errors } = parseFrontmatter("---\nid: X\ntitle: Y\n");
    assert.equal(errors.length, 1);
    assert.match(errors[0].message, /sin cerrar/);
  });

  it("reports a duplicate key with its line", () => {
    const { errors } = parseFrontmatter(
      ["---", "id: A", "id: B", "---", ""].join("\n"),
    );
    assert.equal(errors.length, 1);
    assert.match(errors[0].message, /duplicada/);
    assert.equal(errors[0].line, 3);
  });

  it("reports an invalid line", () => {
    const { errors } = parseFrontmatter(
      ["---", "this has no colon", "---", ""].join("\n"),
    );
    assert.equal(errors.length, 1);
    assert.match(errors[0].message, /no válida/);
  });

  it("reports unexpected indentation under a scalar", () => {
    const { errors } = parseFrontmatter(
      ["---", "title: A", "  oops: B", "---", ""].join("\n"),
    );
    assert.equal(errors.length, 1);
    assert.match(errors[0].message, /Indentación inesperada/);
  });
});
