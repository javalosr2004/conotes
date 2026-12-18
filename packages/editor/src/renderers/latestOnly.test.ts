import assert from "node:assert/strict";
import { test } from "node:test";
import { latestOnly } from "./latestOnly";

test("while one drawing runs, only the newest source waits its turn", async () => {
  const drawn: string[] = [];
  let open = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    open = resolve;
  });
  const draw = latestOnly(async (source) => {
    drawn.push(source);
    await held;
    return null;
  });
  const first = draw("a", true);
  await Promise.resolve();
  const rest = [draw("ab", true), draw("abc", true)];
  open();
  await Promise.all([first, ...rest]);
  assert.deepEqual(drawn, ["a", "abc"]);
});

test("a drawing that fails says why, and the next one still draws", async () => {
  const draw = latestOnly((source) =>
    source === "bad"
      ? Promise.reject(new Error("Unknown arrow\nat line 2"))
      : Promise.resolve(null),
  );
  assert.equal(await draw("bad", false), "Unknown arrow");
  assert.equal(await draw("good", false), null);
});
