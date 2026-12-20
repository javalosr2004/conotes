import assert from "node:assert/strict";
import { test } from "node:test";
import { maxPendingPairings, pairingLifetime, Pairings } from "./pairings";

test("pending pairings are capped across every address until some expire", () => {
  const clock = { time: 0 };
  const pairings = new Pairings(() => clock.time);
  for (let started = 0; started < maxPendingPairings; started += 1) {
    assert.notEqual(
      pairings.start({ name: "Laptop", publicKey: "key", computerHash: null }),
      null,
    );
  }
  assert.equal(
    pairings.start({ name: "Laptop", publicKey: "key", computerHash: null }),
    null,
  );
  clock.time += pairingLifetime;
  assert.notEqual(
    pairings.start({ name: "Laptop", publicKey: "key", computerHash: null }),
    null,
  );
});
