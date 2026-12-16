import assert from "node:assert/strict";
import { mkdtemp, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { isLinkToken, linkToken, readOrCreateSecret } from "./linkSecret";
import { RateLimit } from "./rateLimit";

test("the link secret is made once, readable only by its owner", async () => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-secret-"));
  const path = join(folder, "secret");
  const secret = await readOrCreateSecret(path);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.deepEqual(await readOrCreateSecret(path), secret);
  assert.equal(secret.length, 32);
  assert.equal((await readFile(path, "utf8")).trim().length, 43);
});

test("a link token is the same every time and proves only its own link", () => {
  const secret = Buffer.alloc(32, 7);
  const other = Buffer.alloc(32, 8);
  const linkId = "6f7a8b9c-0d1e-4f2a-8b3c-4d5e6f7a8b9c";
  const token = linkToken(secret, linkId);
  assert.match(token, /^[\w-]{43}$/);
  assert.equal(linkToken(secret, linkId), token);
  assert.equal(isLinkToken(secret, linkId, token), true);
  assert.equal(isLinkToken(other, linkId, token), false);
  assert.equal(isLinkToken(secret, linkId.replace("6f", "7f"), token), false);
  assert.equal(isLinkToken(secret, linkId, `${token}x`), false);
});

test("a rate limit allows a few tries per window and per key", () => {
  const clock = { time: 0 };
  const limit = new RateLimit(2, 60_000, () => clock.time);
  assert.deepEqual(
    [limit.allow("a"), limit.allow("a"), limit.allow("a"), limit.allow("b")],
    [true, true, false, true],
  );
  clock.time += 60_000;
  assert.equal(limit.allow("a"), true);
});
