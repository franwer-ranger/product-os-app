import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { decryptSecret, encryptSecret } from "./crypto";

const env = { ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64") };
const otherEnv = { ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64") };

describe("encryptSecret / decryptSecret", () => {
  it("round-trips a secret", () => {
    const sealed = encryptSecret("github_pat_supersecret", env);
    assert.equal(decryptSecret(sealed, env), "github_pat_supersecret");
  });

  it("does not leak the plaintext in the sealed value", () => {
    const sealed = encryptSecret("github_pat_supersecret", env);
    assert.ok(!sealed.includes("supersecret"));
    assert.match(sealed, /^v1:/);
  });

  it("produces a different ciphertext each time (random IV)", () => {
    const a = encryptSecret("same", env);
    const b = encryptSecret("same", env);
    assert.notEqual(a, b);
  });

  it("rejects a tampered ciphertext", () => {
    const sealed = encryptSecret("secret", env);
    const parts = sealed.split(":");
    const ct = Buffer.from(parts[3], "base64");
    ct[0] ^= 0xff;
    parts[3] = ct.toString("base64");
    assert.throws(() => decryptSecret(parts.join(":"), env));
  });

  it("fails to decrypt with a different key", () => {
    const sealed = encryptSecret("secret", env);
    assert.throws(() => decryptSecret(sealed, otherEnv));
  });

  it("rejects an unrecognized format", () => {
    assert.throws(() => decryptSecret("not-a-sealed-value", env));
  });
});
