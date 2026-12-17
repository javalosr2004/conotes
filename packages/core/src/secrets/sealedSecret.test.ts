import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { sealedSchema } from "@conotes/protocol";
import type { Sealed } from "@conotes/protocol";
import { openSealed, sealSecret } from "./sealedSecret";

function keyPair(): { publicKey: string; privateKey: string } {
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  return {
    publicKey: pair.publicKey
      .export({ type: "spki", format: "der" })
      .toString("base64"),
    privateKey: pair.privateKey
      .export({ type: "pkcs8", format: "der" })
      .toString("base64"),
  };
}

const runtime = keyPair();
const runtimeId = "6c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";
const requestId = "8a7b6c5d-4e3f-4a2b-9c1d-0e9f8a7b6c5d";
const secret = JSON.stringify({ key: "sk-test-4f2a" });

function flipped(base64: string): string {
  const bytes = Buffer.from(base64, "base64");
  bytes[bytes.length - 1] = (bytes.at(-1) ?? 0) ^ 1;
  return bytes.toString("base64");
}

async function refused(sealed: Sealed, opener = runtime.privateKey) {
  await assert.rejects(openSealed(opener, runtimeId, requestId, sealed));
}

test("a sealed secret opens with the runtime's private key", async () => {
  const sealed = await sealSecret(
    runtime.publicKey,
    runtimeId,
    requestId,
    secret,
  );
  assert.ok(sealedSchema.safeParse(sealed).success);
  assert.ok(!JSON.stringify(sealed).includes("sk-test"));
  assert.equal(
    await openSealed(runtime.privateKey, runtimeId, requestId, sealed),
    secret,
  );
});

test("each seal uses a new key and nonce", async () => {
  const first = await sealSecret(
    runtime.publicKey,
    runtimeId,
    requestId,
    secret,
  );
  const second = await sealSecret(
    runtime.publicKey,
    runtimeId,
    requestId,
    secret,
  );
  assert.notEqual(first.key, second.key);
  assert.notEqual(first.iv, second.iv);
  assert.notEqual(first.data, second.data);
});

test("a changed ciphertext, nonce or sender key is refused", async () => {
  const sealed = await sealSecret(
    runtime.publicKey,
    runtimeId,
    requestId,
    secret,
  );
  await refused({ ...sealed, data: flipped(sealed.data) });
  await refused({ ...sealed, iv: flipped(sealed.iv) });
  await refused({ ...sealed, key: keyPair().publicKey });
});

test("a secret sealed for another runtime or request is refused", async () => {
  const forOther = await sealSecret(
    runtime.publicKey,
    "another-runtime",
    requestId,
    secret,
  );
  await refused(forOther);
  const forOtherRequest = await sealSecret(
    runtime.publicKey,
    runtimeId,
    "3d4e5f6a-7b8c-4d9e-8f0a-1b2c3d4e5f6a",
    secret,
  );
  await refused(forOtherRequest);
  const sealed = await sealSecret(
    runtime.publicKey,
    runtimeId,
    requestId,
    secret,
  );
  await refused(sealed, keyPair().privateKey);
});
