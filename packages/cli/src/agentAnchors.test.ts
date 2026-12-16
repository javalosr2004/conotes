import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { Tab, makePlace, serveAgents } from "./testing/agentTabs";
import type { Served } from "./testing/agentTabs";

const page = "Plans.md";
const quote = "Ship the editor.";

async function listedRange(
  server: Served,
): Promise<{ from: number; to: number } | null> {
  const tab = await Tab.open(server);
  const pageId = await tab.subscribe(page);
  const listed = await tab.wait(
    "threads.listed",
    (message) => message.pageId === pageId,
  );
  return listed.threads[0]?.range ?? null;
}

test("a comment on a repeated quote follows its text through edits and a restart", async () => {
  const place = await makePlace({
    [page]: `First: ${quote}\n\nAgain: ${quote}\n`,
  });
  const first = await serveAgents(place, {});
  const tab = await Tab.open(first);
  const pageId = await tab.subscribe(page);
  const threadId = randomUUID();
  tab.send({
    type: "comment.create",
    pageId,
    threadId,
    commentId: randomUUID(),
    anchor: { quote, before: "Again: ", after: "" },
    body: "This one moved.",
    toAgent: null,
  });
  const created = await tab.wait(
    "thread.changed",
    (message) => message.thread.id === threadId,
  );
  const range = created.thread.range;
  assert.ok(range !== null);

  const path = join(place.folder, page);
  const onDisk = await readFile(path, "utf8");
  await writeFile(path, onDisk.replace("Again: ", "Later, after review: "));
  await tab.wait("page.steps", (message) => message.clientId === "disk");
  const shift = "Later, after review: ".length - "Again: ".length;
  const moved = { from: range.from + shift, to: range.to + shift };
  assert.deepEqual(await listedRange(first), moved);

  await first.close();
  const restarted = await serveAgents(place, {});
  assert.deepEqual(await listedRange(restarted), moved);
  await restarted.close();
});
