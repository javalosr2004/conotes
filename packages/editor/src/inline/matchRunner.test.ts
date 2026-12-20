import assert from "node:assert/strict";
import { test } from "node:test";
import { Worker as Thread } from "node:worker_threads";
import { findMatches, matchesPerText, outsideText } from "./findMatches";
import { createMatchRunner } from "./matchRunner";
import type { MatchWorker } from "./matchRunner";

const request = (pattern: RegExp, ...texts: string[]) => ({
  source: pattern.source,
  flags: `${pattern.flags}g`,
  texts,
});

test("matches carry their groups, skip empty and masked text and are capped", () => {
  assert.deepEqual(
    findMatches(request(/([A-Z]+)-(\d+)(!)?/, "See ABC-12 and X-1!", "none")),
    [
      [
        { at: 4, groups: ["ABC-12", "ABC", "12", ""] },
        { at: 15, groups: ["X-1!", "X", "1", "!"] },
      ],
      [],
    ],
  );
  assert.deepEqual(findMatches(request(/x*/, "aaxxa"))[0], [
    { at: 2, groups: ["xx"] },
  ]);
  assert.deepEqual(findMatches(request(/a.b/, `a${outsideText}b a-b`))[0], [
    { at: 4, groups: ["a-b"] },
  ]);
  const many = findMatches(request(/a/, "a".repeat(500)));
  assert.equal(many[0]?.length, matchesPerText);
});

function openThread(): MatchWorker {
  const thread = new Thread(
    `const { parentPort } = require("node:worker_threads");
    parentPort.on("message", ({ source, flags, texts }) => {
      parentPort.postMessage(texts.map((text) => [...text.matchAll(new RegExp(source, flags))].map((match) => ({ at: match.index, groups: [...match] }))));
    });
    parentPort.postMessage("ready");`,
    { eval: true },
  );
  const worker: MatchWorker = {
    onmessage: null,
    onerror: null,
    postMessage: (message) => {
      thread.postMessage(message);
    },
    terminate: () => void thread.terminate(),
  };
  thread.on("message", (data: unknown) => {
    worker.onmessage?.(new MessageEvent("message", { data }));
  });
  return worker;
}

test("a catastrophic pattern is stopped in its worker and the next one still runs", async () => {
  const open: MatchWorker[] = [];
  const run = createMatchRunner(
    () => {
      const worker = openThread();
      open.push(worker);
      return worker;
    },
    { answerMs: 200 },
  );
  let ticks = 0;
  const ticking = setInterval(() => {
    ticks += 1;
  }, 10);
  const slow = run(request(/(a+)+$/, `${"a".repeat(40)}!`));
  const quick = run(request(/b/, "abc"));
  await assert.rejects(slow, /Matching took too long/);
  clearInterval(ticking);
  assert.ok(ticks > 5, "this thread stayed free");
  assert.deepEqual(await quick, [[{ at: 1, groups: ["b"] }]]);
  assert.equal(open.length, 3);
  open.at(-1)?.terminate();
});
