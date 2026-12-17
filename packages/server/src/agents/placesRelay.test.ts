import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { ClientMessage, PlacesShown } from "@conotes/protocol";
import { FakeRuntime } from "../testing/fakeRuntime";
import { TestClient } from "../testing/testClient";
import { eventually, makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";
import { pagesAbove } from "./turns";

const label: PlacesShown = {
  kind: "shown",
  places: [{ kind: "folder", name: "app", branch: "main", missing: false }],
  from: "workspace",
  fromPage: null,
};

async function team() {
  const host = await WorkspaceHost.open(await makeWorkspace({}), {
    saveDelayMs: 600_000,
    snapshotDelayMs: 600_000,
    accessOf: (userId: string) => ({
      role: userId === "ana" ? "owner" : "editor",
      pages: [],
    }),
  });
  const laptop = await FakeRuntime.attach(
    host,
    { userId: "ana", name: "Ana" },
    "ana-laptop",
  );
  const tab = async (userId: string) => {
    const client = new TestClient(host, randomUUID(), userId, userId);
    await client.joined;
    return client;
  };
  return { host, laptop, ana: await tab("ana"), ben: await tab("ben") };
}

function show(
  runtimeId: string,
): Extract<ClientMessage, { type: "places.show" }> {
  return {
    v: 1,
    type: "places.show",
    requestId: randomUUID(),
    runtimeId,
    request: { chatId: randomUUID(), pages: [] },
  };
}

function shownTo(client: TestClient, requestId: string): PlacesShown[] {
  return client.messages.flatMap((message) =>
    message.type === "places.shown" && message.requestId === requestId
      ? [message.answer]
      : [],
  );
}

test("a person sees the labels of where their own computer's agents work, and no one else does", async () => {
  const { laptop, ana, ben } = await team();
  const asked = show(laptop.id);
  await ana.request(asked);
  const relayed = await laptop.waitFor(
    "places.show",
    (message) => message.requestId === asked.requestId,
  );
  assert.deepEqual(relayed.request, asked.request);
  await laptop.receive({
    v: 1,
    type: "places.shown",
    requestId: asked.requestId,
    answer: label,
  });
  await eventually(() => shownTo(ana, asked.requestId)[0]);
  assert.deepEqual(shownTo(ana, asked.requestId), [label]);
  assert.deepEqual(shownTo(ben, asked.requestId), []);
  await assert.rejects(ben.request(show(laptop.id)), /owner/);
  await assert.rejects(ana.request(show("nowhere")), /No such computer/);
});

test("an answer from another computer or a second answer is ignored", async () => {
  const { host, laptop, ana } = await team();
  const other = await FakeRuntime.attach(
    host,
    { userId: "ana", name: "Ana" },
    "ana-desk",
  );
  const asked = show(laptop.id);
  await ana.request(asked);
  await laptop.waitFor("places.show");
  const answer = {
    v: 1,
    type: "places.shown",
    requestId: asked.requestId,
    answer: label,
  } as const;
  await other.receive(answer);
  await laptop.receive(answer);
  await laptop.receive(answer);
  await eventually(() => shownTo(ana, asked.requestId)[0]);
  assert.equal(shownTo(ana, asked.requestId).length, 1);
});

test("an offline computer answers at once that it is offline", async () => {
  const { laptop, ana } = await team();
  await laptop.detach();
  const asked = show(laptop.id);
  await ana.request(asked);
  await eventually(() => shownTo(ana, asked.requestId)[0]);
  assert.deepEqual(shownTo(ana, asked.requestId), [
    { kind: "failed", message: "That computer is offline" },
  ]);
});

test("a turn names its page and every page above it, nearest first", () => {
  const ids: Record<string, string> = {
    "Roadmap.md": "11111111-1111-4111-8111-111111111111",
    "Roadmap/Q1.md": "22222222-2222-4222-8222-222222222222",
  };
  const pageAt = (path: string) =>
    ids[path] === undefined ? null : { pageId: ids[path], path };
  const page = "33333333-3333-4333-8333-333333333333";
  assert.deepEqual(
    pagesAbove(
      {
        kind: "message",
        text: "Go",
        page: { pageId: page, path: "Roadmap/Q1/Week 1.md" },
        selection: null,
      },
      pageAt,
    ),
    [page, ids["Roadmap/Q1.md"], ids["Roadmap.md"]],
  );
  assert.deepEqual(
    pagesAbove(
      { kind: "job", job: "Digest", prompt: "Go", scheduled: true },
      pageAt,
    ),
    [],
  );
});
