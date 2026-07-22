import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { verifyPassword } from "./password";

const env = { INSTANCE_PASSWORD: "correct horse battery staple" };

describe("verifyPassword", () => {
  it("accepts the configured password", () => {
    assert.equal(verifyPassword("correct horse battery staple", env), true);
  });

  it("rejects a wrong password", () => {
    assert.equal(verifyPassword("wrong", env), false);
  });

  it("rejects a password that is a prefix of the real one", () => {
    assert.equal(verifyPassword("correct horse battery stapl", env), false);
  });

  it("throws when the instance password is not configured", () => {
    assert.throws(() => verifyPassword("anything", {}));
  });
});
