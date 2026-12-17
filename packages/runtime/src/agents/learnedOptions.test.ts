import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { test } from "node:test";
import { LearnedOptions } from "./learnedOptions";

test("a failed announcement of learned options is logged, not thrown", async (t) => {
  const logged = t.mock.method(console, "error", () => undefined);
  const learned = new LearnedOptions(() =>
    Promise.reject(new Error("socket closed")),
  );
  learned.learn("fake", { commands: [{ name: "review", description: "" }] });
  await sleep(10);
  assert.equal(logged.mock.callCount(), 1);
  assert.deepEqual(learned.known.get("fake")?.commands, [
    { name: "review", description: "" },
  ]);
});
