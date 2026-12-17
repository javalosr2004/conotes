import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { test } from "node:test";
import { WritePause } from "./writePause";

function later(): { promise: Promise<void>; resolve: () => void } {
  let resolve = (): void => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test("a pause waits for writes in progress and holds back new ones", async () => {
  const pause = new WritePause();
  const order: string[] = [];
  const first = later();
  const writing = pause.during(async () => {
    order.push("write started");
    await first.promise;
    order.push("write ended");
  });
  const held = pause.hold(async () => {
    order.push("pause started");
    await new Promise((resolve) => setTimeout(resolve, 20));
    order.push("pause ended");
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  first.resolve();
  await new Promise((resolve) => setTimeout(resolve, 5));
  const next = pause.during(() => {
    order.push("next write");
    return Promise.resolve();
  });
  await Promise.all([writing, held, next]);
  assert.deepEqual(order, [
    "write started",
    "write ended",
    "pause started",
    "pause ended",
    "next write",
  ]);
});

test("writes inside a write never wait for a pause that is waiting", async () => {
  const pause = new WritePause();
  const inner = later();
  const outer = pause.during(async () => {
    await inner.promise;
    await pause.during(() => Promise.resolve());
  });
  let paused = false;
  const held = pause.hold(() => {
    paused = true;
    return Promise.resolve();
  });
  inner.resolve();
  await outer;
  await held;
  assert.ok(paused);
});

test("two pauses run one after the other", async () => {
  const pause = new WritePause();
  let holding = 0;
  let most = 0;
  const hold = (): Promise<void> =>
    pause.hold(async () => {
      holding += 1;
      most = Math.max(most, holding);
      await new Promise((resolve) => setTimeout(resolve, 5));
      holding -= 1;
    });
  await Promise.all([hold(), hold(), hold()]);
  assert.equal(most, 1);
});

test("a failed write still lets a pause begin", async () => {
  const pause = new WritePause();
  await assert.rejects(pause.during(() => Promise.reject(new Error("no"))));
  let paused = false;
  await pause.hold(() => {
    paused = true;
    return Promise.resolve();
  });
  assert.ok(paused);
});

test("a waiting pause holds back new writes, so taking turns cannot starve it", async () => {
  const pause = new WritePause();
  let running = true;
  let writes = 0;
  const writer = async (offset: number): Promise<void> => {
    await sleep(offset);
    while (running) {
      await pause.during(async () => {
        writes += 1;
        await sleep(10);
      });
    }
  };
  const writers = [writer(0), writer(5)];
  await sleep(15);
  const started = Date.now();
  let writesWhileHeld = -1;
  await pause.hold(async () => {
    const before = writes;
    await sleep(30);
    writesWhileHeld = writes - before;
  });
  const waited = Date.now() - started;
  running = false;
  await Promise.all(writers);
  assert.ok(waited < 200, `the pause waited ${String(waited)} ms`);
  assert.equal(writesWhileHeld, 0);
});

test("a write started from inside an ended write waits for the pause", async () => {
  const pause = new WritePause();
  const timer = later();
  const order: string[] = [];
  let late: Promise<void> = Promise.resolve();
  await pause.during(() => {
    setTimeout(() => {
      timer.resolve();
    }, 20);
    late = timer.promise.then(() =>
      pause.during(() => {
        order.push("late write");
        return Promise.resolve();
      }),
    );
    return Promise.resolve();
  });
  const held = pause.hold(async () => {
    order.push("pause started");
    await sleep(40);
    order.push("pause ended");
  });
  await Promise.all([held, late]);
  assert.deepEqual(order, ["pause started", "pause ended", "late write"]);
});
