import assert from "node:assert/strict";
import { test } from "node:test";
import type { EditorHandle, EditorOptions, Peer } from "@conotes/editor";
import type { StepJson } from "@conotes/protocol";
import { Window } from "happy-dom";
import type { OutgoingMessage } from "../connection/messages";
import type { MountEditor } from "./editorBoundary";
import { createPageSessions } from "./pageSessions";

Object.assign(globalThis, { document: new Window().document });

const pageA = "00000000-0000-4000-8000-00000000000a";
const pageB = "00000000-0000-4000-8000-00000000000b";
const pageC = "00000000-0000-4000-8000-00000000000c";
const step: StepJson = { stepType: "replace", from: 1, to: 1 };
const doc = { type: "doc" as const, content: [] };

interface FakeEditor {
  options: EditorOptions;
  version: number;
  pending: boolean;
  received: string[];
  rebased: number[];
  resent: number;
  peers: readonly Peer[];
  titles: string[];
  destroyed: boolean;
}

function harness(open = true) {
  const sent: OutgoingMessage[] = [];
  const connection = { open };
  const editors: FakeEditor[] = [];
  const mount: MountEditor = (_place, options) => {
    const fake: FakeEditor = {
      options,
      version: options.version,
      pending: false,
      received: [],
      rebased: [],
      resent: 0,
      peers: [],
      titles: [],
      destroyed: false,
    };
    editors.push(fake);
    const handle: EditorHandle = {
      version: () => fake.version,
      hasPending: () => fake.pending,
      receiveSteps: (steps, clientId) => {
        fake.received.push(clientId);
        fake.version += steps.length;
      },
      rebase: (_doc, version) => {
        fake.rebased.push(version);
        fake.version = version;
      },
      resendSteps: () => {
        fake.resent += 1;
      },
      setPeers: (peers) => {
        fake.peers = peers;
      },
      setTitle: (title) => {
        fake.titles.push(title);
      },
      destroy: () => {
        fake.destroyed = true;
      },
      focusTitle: () => undefined,
      follow: () => undefined,
      run: () => true,
      can: () => true,
      chooseSlash: () => true,
      setLink: () => true,
      insertImage: () => true,
      selectionRect: () => null,
      blockElement: () => null,
      scrollToBlock: () => undefined,
      focus: () => undefined,
      selectBlocksIn: () => undefined,
    };
    return handle;
  };
  const pages = createPageSessions(
    {
      clientId: "tab-1",
      send: (message) => sent.push(message),
      isOpen: () => connection.open,
    },
    {
      titleOf: () => "Plan",
      rename: () => undefined,
      fileUrl: (_pageId, href) => href,
      openLink: () => undefined,
    },
    mount,
    2,
  );
  const snapshot = (pageId: string, version: number): void => {
    pages.receive({ v: 1, type: "page.snapshot", pageId, version, doc });
  };
  const steps = (pageId: string, version: number, clientId: string): void => {
    pages.receive({
      v: 1,
      type: "page.steps",
      pageId,
      version,
      clientId,
      steps: [step],
    });
  };
  return { pages, sent, connection, editors, snapshot, steps };
}

function kinds(sent: readonly OutgoingMessage[]): string[] {
  return sent.map((message) =>
    message.type === "page.subscribe" && message.version !== undefined
      ? `${message.type}@${message.version}`
      : message.type,
  );
}

test("retaining pages subscribes the warm ones and closes the rest", () => {
  const { pages, sent, editors, snapshot } = harness();
  pages.retain([pageA, pageB]);
  snapshot(pageB, 3);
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
  assert.deepEqual([...pages.sessions.get().keys()].sort(), [pageA, pageC]);
  assert.equal(editors[0]?.destroyed, true);
});

test("one editor per page: a later snapshot rebases it", () => {
  const { pages, editors, snapshot } = harness();
  pages.retain([pageA]);
  snapshot(pageA, 4);
  assert.equal(editors.length, 1);
  assert.equal(editors[0]?.options.clientId, "tab-1");
  assert.equal(editors[0].options.title, "Plan");
  snapshot(pageA, 9);
  assert.equal(editors.length, 1);
  assert.deepEqual(editors[0].rebased, [9]);
});

test("steps apply at the editor's version, and a gap asks to catch up", () => {
  const { pages, sent, editors, snapshot, steps } = harness();
  pages.retain([pageA]);
  snapshot(pageA, 4);
  steps(pageA, 4, "tab-2");
  steps(pageA, 4, "tab-2");
  steps(pageA, 7, "tab-2");
  steps(pageA, 8, "tab-2");
  assert.deepEqual(editors[0]?.received, ["tab-2"]);
  assert.deepEqual(kinds(sent), ["page.subscribe", "page.subscribe@5"]);
});

test("after a reconnect each page asks for what it missed and resends", () => {
  const { pages, sent, editors, snapshot, steps } = harness();
  pages.retain([pageA, pageB]);
  snapshot(pageA, 2);
  steps(pageA, 2, "tab-1");
  sent.length = 0;
  pages.resubscribe();
  assert.deepEqual(kinds(sent), ["page.subscribe@3", "page.subscribe"]);
  assert.equal(editors[0]?.resent, 1);
});

test("a page with unconfirmed steps stays open when it is no longer warm", () => {
  const { pages, editors, snapshot } = harness();
  pages.retain([pageA]);
  snapshot(pageA, 0);
  if (editors[0] !== undefined) editors[0].pending = true;
  pages.retain([pageB, pageC]);
  assert.ok(pages.sessions.get().has(pageA));
});

test("steps go out with the socket's client id, and not while offline", () => {
  const { pages, sent, connection, editors, snapshot } = harness();
  pages.retain([pageA]);
  snapshot(pageA, 5);
  editors[0]?.options.onSteps({ version: 5, steps: [step] });
  connection.open = false;
  editors[0]?.options.onSteps({ version: 6, steps: [step] });
  assert.deepEqual(sent.at(-1), {
    type: "page.steps",
    pageId: pageA,
    version: 5,
    clientId: "tab-1",
    steps: [step],
  });
  assert.equal(
    sent.filter((message) => message.type === "page.steps").length,
    1,
  );
});

test("peers leave out this tab, and titles follow the tree", () => {
  const { pages, editors, snapshot } = harness();
  pages.retain([pageA]);
  snapshot(pageA, 0);
  const peer = (clientId: string) => ({
    clientId,
    name: "You",
    color: "#5b82a6",
    agent: false,
    selection: null,
  });
  pages.receive({
    v: 1,
    type: "presence.changed",
    pageId: pageA,
    peers: [peer("tab-1"), peer("tab-2")],
  });
  assert.deepEqual(
    editors[0]?.peers.map((other) => other.clientId),
    ["tab-2"],
  );
  pages.showTitles();
  assert.deepEqual(editors[0].titles, ["Plan"]);
});

test("history arrives newest first and previews by entry", () => {
  const { pages } = harness();
  pages.retain([pageA]);
  const entry = (id: string, at: string) => ({
    id,
    at,
    by: "local",
    kind: "snapshot" as const,
  });
  pages.receive({
    v: 1,
    type: "history.listed",
    pageId: pageA,
    entries: [
      entry("old", "2026-12-14T10:00:00.000Z"),
      entry("new", "2026-12-15T10:00:00.000Z"),
    ],
  });
  pages.receive({
    v: 1,
    type: "history.added",
    pageId: pageA,
    entry: entry("newest", "2026-12-15T11:00:00.000Z"),
  });
  pages.receive({
    v: 1,
    type: "history.version",
    pageId: pageA,
    entryId: "old",
    doc,
  });
  const state = pages.sessions.get().get(pageA)?.state.get();
  assert.deepEqual(
    state?.history?.map((item) => item.id),
    ["newest", "new", "old"],
  );
  assert.equal(state.preview?.entryId, "old");
});

test("a page the server stopped following asks to follow it again", () => {
  const { pages, sent, snapshot } = harness();
  pages.retain([pageA]);
  snapshot(pageA, 4);
  const lost = {
    v: 1,
    type: "error",
    code: "not-subscribed",
    message: "This tab was not following the page",
    request: "page.steps",
    pageId: pageA,
  } as const;
  pages.receive(lost);
  pages.receive(lost);
  assert.deepEqual(kinds(sent), ["page.subscribe", "page.subscribe@4"]);
});
