import assert from "node:assert/strict";
import { test } from "node:test";
import { maxPendingPairings, pairingLifetime, Pairings } from "./pairings";

test("pending pairings are capped across every address until some expire", () => {
  const clock = { time: 0 };
  const pairings = new Pairings(() => clock.time);
  for (let started = 0; started < maxPendingPairings; started += 1) {
    assert.notEqual(pairings.start({ name: "Laptop", publicKey: "key" }), null);
  }
  assert.equal(pairings.start({ name: "Laptop", publicKey: "key" }), null);
  clock.time += pairingLifetime;
  assert.notEqual(pairings.start({ name: "Laptop", publicKey: "key" }), null);
});
