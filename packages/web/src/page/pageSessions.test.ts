import assert from "node:assert/strict";
import { test } from "node:test";
import type { OutgoingMessage } from "../connection/messages";
import { createPageSessions } from "./pageSessions";

const pageA = "00000000-0000-4000-8000-00000000000a";
const pageB = "00000000-0000-4000-8000-00000000000b";
const pageC = "00000000-0000-4000-8000-00000000000c";
const step = { stepType: "replace", from: 1, to: 1 };

function harness(open = true) {
  const sent: OutgoingMessage[] = [];
  const state = { open };
  const pages = createPageSessions(
    {
      clientId: "tab-1",
      send: (message) => sent.push(message),
      isOpen: () => state.open,
    },
    2,
  );
  return { pages, sent, state };
}

test("retaining pages subscribes the warm ones and unsubscribes the rest", () => {
  const { pages, sent } = harness();
  pages.retain([pageA, pageB]);
  pages.retain([pageC, pageA, pageB]);
  assert.deepEqual(
    sent.map((message) => [
      message.type,
      "pageId" in message ? message.pageId : null,
    ]),
    [
      ["page.subscribe", pageA],
      ["page.subscribe", pageB],
      ["page.unsubscribe", pageB],
      ["page.subscribe", pageC],
    ],
  );
  assert.deepEqual(
    [...pages.sessions.get().keys()].sort(),
    [pageA, pageC].sort(),
  );
});

test("a page with unconfirmed steps stays subscribed even when it is no longer warm", () => {
  const { pages } = harness();
  pages.retain([pageA]);
  pages.sendSteps(pageA, [step]);
  pages.retain([pageB, pageC]);
  assert.ok(pages.sessions.get().has(pageA));
});

test("steps are confirmed by the server's broadcast with our client id", () => {
  const { pages, sent } = harness();
  pages.retain([pageA]);
  pages.receive({
    v: 1,
    type: "page.snapshot",
    pageId: pageA,
    version: 4,
    doc: { type: "doc" },
  });
  pages.sendSteps(pageA, [step, step]);
  pages.sendSteps(pageA, [step]);
  const stepMessages = sent.filter((message) => message.type === "page.steps");
  assert.deepEqual(
    stepMessages.map((message) => message.version),
    [4, 6],
  );
  pages.receive({
    v: 1,
    type: "page.steps",
    pageId: pageA,
    version: 4,
    clientId: "tab-1",
    steps: [step, step],
  });
  const page = pages.sessions.get().get(pageA)?.get();
  assert.deepEqual([page?.version, page?.unconfirmed.length], [6, 1]);
});

test("other people's steps move the version without touching our unconfirmed work", () => {
  const { pages } = harness();
  pages.retain([pageA]);
  pages.sendSteps(pageA, [step]);
  pages.receive({
    v: 1,
    type: "page.steps",
    pageId: pageA,
    version: 0,
    clientId: "tab-2",
    steps: [step],
  });
  const page = pages.sessions.get().get(pageA)?.get();
  assert.deepEqual([page?.version, page?.unconfirmed.length], [1, 1]);
});

test("after a reconnect every warm page subscribes again and resends what is unconfirmed", () => {
  const { pages, sent, state } = harness(false);
  pages.retain([pageA, pageB]);
  pages.sendSteps(pageA, [step]);
  assert.equal(sent.length, 0);
  state.open = true;
  pages.resubscribe();
  assert.deepEqual(
    sent.map((message) => message.type),
    ["page.subscribe", "page.steps", "page.subscribe"],
  );
});

test("history messages fill the page's versions and preview", () => {
  const { pages } = harness();
  pages.retain([pageA]);
  const entry = {
    id: "v1",
    at: "2026-12-15T09:00:00.000Z",
    by: "you",
    kind: "snapshot" as const,
  };
  pages.receive({
    v: 1,
    type: "history.listed",
    pageId: pageA,
    entries: [entry],
  });
  pages.receive({
    v: 1,
    type: "history.added",
    pageId: pageA,
    entry: { ...entry, id: "v2" },
  });
  pages.receive({
    v: 1,
    type: "history.previewed",
    pageId: pageA,
    versionId: "v1",
    doc: { type: "doc" },
  });
  const page = pages.sessions.get().get(pageA)?.get();
  assert.deepEqual(
    [page?.history?.map((version) => version.id), page?.preview?.versionId],
    [["v2", "v1"], "v1"],
  );
});

test("a snapshot at the version we already have keeps the page as it is", () => {
  const { pages } = harness();
  pages.retain([pageA]);
  const doc = { type: "doc" as const };
  pages.receive({
    v: 1,
    type: "page.snapshot",
    pageId: pageA,
    version: 3,
    doc,
  });
  const before = pages.sessions.get().get(pageA)?.get();
  pages.receive({
    v: 1,
    type: "page.snapshot",
    pageId: pageA,
    version: 3,
    doc: { type: "doc" },
  });
  assert.equal(pages.sessions.get().get(pageA)?.get(), before);
  pages.receive({
    v: 1,
    type: "page.snapshot",
    pageId: pageA,
    version: 5,
    doc,
  });
  assert.equal(pages.sessions.get().get(pageA)?.get().snapshotCount, 2);
});
