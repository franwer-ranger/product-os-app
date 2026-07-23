import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  createSessionToken,
  DEFAULT_SESSION_TTL_SECONDS,
  verifySessionToken,
} from "./session";

const env = { SESSION_SECRET: "x".repeat(40) };
const otherEnv = { SESSION_SECRET: "y".repeat(40) };

describe("session tokens", () => {
  it("creates and verifies a valid token", () => {
    const now = Date.now();
    const token = createSessionToken(env, now);
    const result = verifySessionToken(token, env, now + 1000);
    assert.equal(result.valid, true);
  });

  it("rejects a token signed with another secret", () => {
    const token = createSessionToken(env);
    const result = verifySessionToken(token, otherEnv);
    assert.deepEqual(result, { valid: false, reason: "bad_signature" });
  });

  it("rejects an expired token", () => {
    const now = Date.now();
    const token = createSessionToken(env, now, 60);
    const result = verifySessionToken(token, env, now + 61_000);
    assert.deepEqual(result, { valid: false, reason: "expired" });
  });

  it("rejects a tampered payload", () => {
    const token = createSessionToken(env);
    const [payload, sig] = token.split(".");
    const forged = Buffer.from('{"iat":0,"exp":9999999999}').toString(
      "base64url",
    );
    const result = verifySessionToken(`${forged}.${sig}`, env);
    assert.equal(result.valid, false);
    assert.notEqual(payload, forged);
  });

  it("rejects a missing or malformed token", () => {
    assert.deepEqual(verifySessionToken(undefined, env), {
      valid: false,
      reason: "malformed",
    });
    assert.deepEqual(verifySessionToken("nodot", env), {
      valid: false,
      reason: "malformed",
    });
  });

  it("defaults to a 7-day lifetime", () => {
    assert.equal(DEFAULT_SESSION_TTL_SECONDS, 7 * 24 * 60 * 60);
  });
});
