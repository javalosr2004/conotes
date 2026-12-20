import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  EditorHandle,
  EditorOptions,
  HighlightRange,
  Peer,
  StepOrigin,
} from "@conotes/editor";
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
const turnOne = "00000000-0000-4000-8000-0000000000f1";
const threadOne = "00000000-0000-4000-8000-0000000000e1";
const threadTwo = "00000000-0000-4000-8000-0000000000e2";
const at = "2026-12-16T10:00:00.000Z";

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
  origins: StepOrigin[];
  highlights: (readonly HighlightRange[] | string)[];
  previews: string[];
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
      origins: [],
      highlights: [],
      previews: [],
    };
    editors.push(fake);
    const handle: EditorHandle = {
      version: () => fake.version,
      hasPending: () => fake.pending,
      receiveSteps: (steps, clientId, origin = {}) => {
        fake.received.push(clientId);
        fake.origins.push(origin);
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
      markdown: () => "",
      selectedText: () => "",
      insertMarkdown: () => true,
      chooseSlash: () => true,
      chooseWiki: () => true,
      chooseMention: () => true,
      setLink: () => true,
      holdPlace: () => null,
      selectionRect: () => null,
      blockElement: () => null,
      scrollToBlock: () => undefined,
      focus: () => undefined,
      writeBelow: () => false,
      selectBlocksIn: () => undefined,
      setThreads: (ranges) => {
        fake.highlights.push(ranges);
      },
      setThread: (id, range) => {
        fake.highlights.push(range === null ? `-${id}` : `+${id}`);
      },
      setActiveThread: () => undefined,
      selectionAnchor: () => null,
      startComment: () => null,
      endComment: () => undefined,
      threadRect: () => null,
      showCardIn: () => undefined,
      startPreview: (preview) => {
        fake.previews.push(`start ${preview.editId} ${preview.label}`);
      },
      previewText: (editId, delta) => {
        fake.previews.push(`text ${editId} ${delta}`);
      },
      endPreview: (editId) => {
        fake.previews.push(`end ${editId}`);
      },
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
      watchFileUrl: () => () => undefined,
      watchPageIcon: () => () => undefined,
      remoteImages: {
        allowed: () => false,
        allow: () => undefined,
        frameUrl: () => "about:blank",
      },
      openLink: () => undefined,
      describeTurn: (turnId) =>
        turnId === turnOne ? { agent: "Claude Code", chat: "Roadmap" } : null,
      showThread: () => undefined,
      readOnly: () => false,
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

test("typing counts as unsaved until the server confirms it, on any open page", () => {
  const { pages, editors, snapshot } = harness();
  pages.retain([pageA, pageB]);
  assert.equal(pages.hasUnsaved(), false);
  snapshot(pageA, 4);
  snapshot(pageB, 1);
  assert.equal(pages.hasUnsaved(), false);
  const behind = editors[1];
  assert.ok(behind);
  behind.pending = true;
  assert.equal(pages.hasUnsaved(), true);
  behind.pending = false;
  assert.equal(pages.hasUnsaved(), false);
});

test("what waits for saved typing runs once, when the server confirms it", () => {
  const { pages, editors, snapshot, steps } = harness();
  pages.retain([pageA]);
  snapshot(pageA, 0);
  const ran: string[] = [];
  pages.whenSaved(() => ran.push("now"));
  assert.deepEqual(ran, ["now"]);
  const editor = editors[0];
  assert.ok(editor);
  editor.pending = true;
  pages.whenSaved(() => ran.push("replaced"));
  pages.whenSaved(() => ran.push("later"));
  steps(pageA, 0, "tab-2");
  assert.deepEqual(ran, ["now"]);
  editor.pending = false;
  steps(pageA, 1, "tab-1");
  steps(pageA, 2, "tab-1");
  assert.deepEqual(ran, ["now", "later"]);
  editor.pending = true;
  pages.whenSaved(() => ran.push("cancelled"))();
  editor.pending = false;
  steps(pageA, 3, "tab-1");
  assert.deepEqual(ran, ["now", "later"]);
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

test("an agent's steps carry their turn and edit to the editor, and its caret names the chat", () => {
  const { pages, editors, snapshot } = harness();
  pages.retain([pageA]);
  snapshot(pageA, 3);
  pages.receive({
    v: 1,
    type: "page.steps",
    pageId: pageA,
    version: 3,
    clientId: `agent:${turnOne}`,
    steps: [step],
    turnId: turnOne,
    editId: "e1",
  });
  assert.deepEqual(editors[0]?.origins, [{ turnId: turnOne, editId: "e1" }]);
  pages.receive({
    v: 1,
    type: "presence.changed",
    pageId: pageA,
    peers: [
      {
        clientId: `agent:${turnOne}`,
        name: "Claude Code",
        color: "#a8844c",
        agent: true,
        turnId: turnOne,
        selection: { anchor: 4, head: 4 },
      },
    ],
  });
  assert.equal(editors[0].peers[0]?.name, "Claude Code · Roadmap");
});

test("a long edit's preview starts, streams and ends in the editor", () => {
  const { pages, editors, snapshot } = harness();
  pages.retain([pageA]);
  snapshot(pageA, 3);
  const address = { v: 1 as const, pageId: pageA, editId: "e1" };
  pages.receive({
    ...address,
    type: "preview.started",
    turnId: turnOne,
    version: 3,
    from: 5,
    to: 5,
  });
  pages.receive({ ...address, type: "preview.text", delta: "New text" });
  pages.receive({ ...address, type: "preview.ended" });
  assert.deepEqual(editors[0]?.previews, [
    "start e1 Claude Code is writing · Roadmap",
    "text e1 New text",
    "end e1",
  ]);
});

test("open threads highlight their text, and a resolved one stops", () => {
  const { pages, editors, snapshot } = harness();
  pages.retain([pageA]);
  snapshot(pageA, 3);
  const thread = (id: string, resolved: boolean, from: number) => ({
    id,
    anchor: { quote: "Ship", before: "", after: "" },
    resolved,
    comments: [
      {
        id: "00000000-0000-4000-8000-0000000000c1",
        author: { kind: "person" as const, userId: "me", name: "Ana" },
        body: "Why now?",
        createdAt: at,
      },
    ],
    range: { from, to: from + 4 },
  });
  pages.receive({
    v: 1,
    type: "threads.listed",
    pageId: pageA,
    version: 3,
    threads: [thread(threadOne, false, 1), thread(threadTwo, true, 9)],
  });
  pages.receive({
    v: 1,
    type: "thread.changed",
    pageId: pageA,
    version: 3,
    thread: thread(threadOne, true, 1),
  });
  assert.deepEqual(editors[0]?.highlights, [
    [{ id: threadOne, from: 1, to: 5 }],
    `-${threadOne}`,
  ]);
  const comments = pages.sessions.get().get(pageA)?.state.get().comments;
  assert.deepEqual(
    comments?.threads?.map((item) => [item.id, item.resolved]),
    [
      [threadOne, true],
      [threadTwo, true],
    ],
  );
});

test("a caret goes out only once this tab's steps are confirmed, with their version", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const { pages, sent, editors, snapshot } = harness();
  pages.retain([pageA]);
  snapshot(pageA, 4);
  const editor = editors[0];
  assert.ok(editor);
  const caretAt = (head: number): void => {
    editor.options.onChange?.({
      selection: { anchor: head, head },
      empty: true,
      wholeBlocks: false,
      block: null,
      marks: [],
      link: null,
      slash: null,
      wiki: null,
      mention: null,
      canUndo: false,
      canRedo: false,
      table: null,
      headings: [],
    });
    context.mock.timers.tick(60);
  };
  const carets = () =>
    sent.filter((message) => message.type === "presence.update");
  editor.pending = true;
  caretAt(5);
  assert.deepEqual(carets(), []);
  editor.pending = false;
  editor.version = 5;
  caretAt(5);
  assert.deepEqual(carets(), [
    {
      type: "presence.update",
      pageId: pageA,
      version: 5,
      selection: { anchor: 5, head: 5 },
    },
  ]);
});

test("a mention sent from the page waits until the page's own steps are confirmed", () => {
  const { pages, sent, editors, snapshot, steps } = harness();
  pages.retain([pageA]);
  snapshot(pageA, 4);
  const editor = editors[0];
  assert.ok(editor);
  editor.pending = true;
  editor.options.onSendMention?.("m1", "@Claude help");
  assert.deepEqual(kinds(sent), ["page.subscribe"]);
  editor.pending = false;
  steps(pageA, 4, "tab-1");
  steps(pageA, 5, "tab-2");
  assert.deepEqual(sent.at(-1), {
    type: "mention.send",
    pageId: pageA,
    mentionId: "m1",
    text: "@Claude help",
  });
  assert.deepEqual(kinds(sent), ["page.subscribe", "mention.send"]);
});
