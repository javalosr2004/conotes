import assert from "node:assert/strict";
import { test } from "node:test";
import { hashPassword, passwordMatches } from "./passwords";

test("a password hash is salted scrypt that only its password matches", async () => {
  const first = await hashPassword("correct horse battery");
  const second = await hashPassword("correct horse battery");
  assert.match(first, /^scrypt\$16384\$8\$1\$[\w-]{22}\$[\w-]{86}$/);
  assert.notEqual(first, second);
  assert.equal(first.includes("correct horse"), false);
  assert.equal(await passwordMatches("correct horse battery", first), true);
  assert.equal(await passwordMatches("correct horse batterY", first), false);
  assert.equal(await passwordMatches("correct horse battery", null), false);
  assert.equal(await passwordMatches("x", "plain$text"), false);
});
