import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createGitHubClient, GitHubError } from "./client";

const TOKEN = "github_pat_do_not_leak_me";

function jsonResponse(
  body: unknown,
  init: { status?: number; headers?: Record<string, string> } = {},
): Response {
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { "Content-Type": "application/json", ...init.headers },
  });
}

function clientWith(
  responder: (url: string, init?: RequestInit) => Response | Promise<Response>,
) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = typeof url === "string" ? url : url.toString();
    calls.push({ url: u, init });
    return responder(u, init);
  }) as unknown as typeof fetch;
  return {
    client: createGitHubClient({ token: TOKEN, fetchImpl }),
    calls,
  };
}

describe("GitHub client", () => {
  it("validates access and returns the default branch", async () => {
    const { client, calls } = clientWith(() =>
      jsonResponse({ default_branch: "main" }),
    );
    const info = await client.validateAccess("acme", "vault");
    assert.deepEqual(info, {
      owner: "acme",
      repo: "vault",
      defaultBranch: "main",
    });
    // Token is sent only in the Authorization header.
    const auth = (calls[0].init?.headers as Record<string, string>)[
      "Authorization"
    ];
    assert.equal(auth, `Bearer ${TOKEN}`);
  });

  it("maps 401 to an unauthorized error without leaking the token", async () => {
    const { client } = clientWith(() =>
      jsonResponse({ message: "Bad credentials" }, { status: 401 }),
    );
    await assert.rejects(client.validateAccess("acme", "vault"), (error) => {
      assert.ok(error instanceof GitHubError);
      assert.equal(error.code, "unauthorized");
      assert.ok(!error.message.includes(TOKEN));
      return true;
    });
  });

  it("maps repo 404 to no_access", async () => {
    const { client } = clientWith(() =>
      jsonResponse({ message: "Not Found" }, { status: 404 }),
    );
    await assert.rejects(client.validateAccess("acme", "vault"), (error) => {
      assert.equal((error as GitHubError).code, "no_access");
      return true;
    });
  });

  it("maps 403 with exhausted rate limit to rate_limit", async () => {
    const { client } = clientWith(() =>
      jsonResponse(
        { message: "rate limited" },
        { status: 403, headers: { "x-ratelimit-remaining": "0" } },
      ),
    );
    await assert.rejects(client.listBranches("acme", "vault"), (error) => {
      assert.equal((error as GitHubError).code, "rate_limit");
      return true;
    });
  });

  it("maps 403 without rate limit to no_access", async () => {
    const { client } = clientWith(() =>
      jsonResponse({ message: "forbidden" }, { status: 403 }),
    );
    await assert.rejects(client.listBranches("acme", "vault"), (error) => {
      assert.equal((error as GitHubError).code, "no_access");
      return true;
    });
  });

  it("maps a missing branch to branch_missing", async () => {
    const { client } = clientWith(() =>
      jsonResponse({ message: "Not Found" }, { status: 404 }),
    );
    await assert.rejects(
      client.getBranchHead("acme", "vault", "ghost"),
      (error) => {
        assert.equal((error as GitHubError).code, "branch_missing");
        return true;
      },
    );
  });

  it("maps 5xx to a temporary error", async () => {
    const { client } = clientWith(() =>
      jsonResponse({ message: "boom" }, { status: 503 }),
    );
    await assert.rejects(client.getBranchHead("a", "b", "main"), (error) => {
      assert.equal((error as GitHubError).code, "temporary");
      return true;
    });
  });

  it("maps a network failure to a temporary error without the token", async () => {
    const { client } = clientWith(() => {
      throw new Error(`network down for ${TOKEN}`);
    });
    await assert.rejects(client.validateAccess("a", "b"), (error) => {
      assert.equal((error as GitHubError).code, "temporary");
      assert.ok(!(error as Error).message.includes(TOKEN));
      return true;
    });
  });

  it("gets the branch head sha", async () => {
    const { client } = clientWith(() =>
      jsonResponse({ commit: { sha: "abc123" } }),
    );
    assert.equal(await client.getBranchHead("a", "b", "main"), "abc123");
  });

  it("reads and paginates the tree", async () => {
    const { client } = clientWith(() =>
      jsonResponse({
        tree: [
          { path: "01 Projects/x/project.md", type: "blob", sha: "s1" },
          { path: "01 Projects/x", type: "tree", sha: "s2" },
          { path: "note.txt", type: "commit", sha: "s3" },
        ],
        truncated: false,
      }),
    );
    const tree = await client.getTree("a", "b", "sha");
    assert.equal(tree.truncated, false);
    assert.equal(tree.entries.length, 2); // commit entries filtered out
  });

  it("decodes a base64 blob", async () => {
    const content = Buffer.from("# hola", "utf8").toString("base64");
    const { client } = clientWith(() =>
      jsonResponse({ content, encoding: "base64" }),
    );
    assert.equal(await client.getBlob("a", "b", "sha"), "# hola");
  });

  it("lists branches across pages", async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => ({ name: `b${i}` }));
    const { client } = clientWith((url) =>
      url.includes("page=2")
        ? jsonResponse([{ name: "last" }])
        : jsonResponse(page1),
    );
    const branches = await client.listBranches("a", "b");
    assert.equal(branches.length, 101);
    assert.equal(branches[100], "last");
  });

  it("creates Git objects and advances a branch without force", async () => {
    const { client, calls } = clientWith((url) => {
      if (url.endsWith("/git/blobs")) {
        return jsonResponse({ sha: "blob-new" }, { status: 201 });
      }
      if (url.endsWith("/git/trees")) {
        return jsonResponse({ sha: "tree-new" }, { status: 201 });
      }
      if (url.endsWith("/git/commits")) {
        return jsonResponse({ sha: "commit-new" }, { status: 201 });
      }
      return jsonResponse({ ref: "refs/heads/main" });
    });
    assert.equal(await client.createBlob("a", "b", "hola"), "blob-new");
    assert.equal(
      await client.createTree("a", "b", "tree-old", "story.md", "blob-new"),
      "tree-new",
    );
    assert.equal(
      await client.createCommit("a", "b", "message", "tree-new", "head-old"),
      "commit-new",
    );
    await client.updateBranch("a", "b", "main", "commit-new");

    assert.deepEqual(JSON.parse(String(calls[3].init?.body)), {
      sha: "commit-new",
      force: false,
    });
  });

  it("maps protected branches and non-fast-forward updates without leaking details", async () => {
    const protectedClient = clientWith(() =>
      jsonResponse(
        { message: "Protected branch update failed for refs/heads/main." },
        { status: 422 },
      ),
    ).client;
    await assert.rejects(
      protectedClient.updateBranch("a", "b", "main", "commit"),
      (error) => {
        assert.equal((error as GitHubError).code, "protected");
        return true;
      },
    );

    const conflictClient = clientWith(() =>
      jsonResponse({ message: "Update is not a fast forward" }, { status: 422 }),
    ).client;
    await assert.rejects(
      conflictClient.updateBranch("a", "b", "main", "commit"),
      (error) => {
        assert.equal((error as GitHubError).code, "conflict");
        return true;
      },
    );
  });
});
