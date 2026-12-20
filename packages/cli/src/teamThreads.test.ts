import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { newChat, sendMessage, turnEnded } from "./testing/agentTabs";
import { eventually } from "./testing/remoteTeam";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { mentionMarkdown, mentionHref } from "@conotes/core";
import { editingTeam, checkedFrames } from "./testing/editingTeam";
for (const mode of ["local", "remote"] as const) {
  test(
    mode + " uses the comment, plugin and job tools and adds workspace files",
    async () => {
      const { tab, mate, team, runtime, pageId, proxy } =
        await editingTeam(mode);
      const threadId = randomUUID();
      tab.send({
        type: "comment.create",
        pageId,
        threadId,
        commentId: randomUUID(),
        anchor: { quote: "Ship", before: "", after: "" },
        body: "Resolve this",
        toAgent: { agent: { agent: "tools", runtimeId: runtime.id } },
      });
      await mate.wait(
        "thread.changed",
        (m) => m.thread.id === threadId && m.thread.resolved,
      );
      await tab.wait("job.changed", (m) => m.job.name === "Hidden digest");
      const read = (path: string) =>
        readFile(join(team.folder, path), "utf8").catch(() => "");
      await eventually(
        async () =>
          (await read("Photo.svg")) === "<svg></svg>" &&
          (await read("Table.csv")) === "one,two",
        "agent files",
      );
      tab.send({ type: "page.setIcon", path: "Roadmap.md", icon: "🚀" });
      await mate.wait("tree.changed", (m) => JSON.stringify(m).includes("🚀"));
      if (proxy)
        checkedFrames(proxy, tab, mate, [
          "Hidden digest",
          "list-secret",
          "plugin-secret",
          "jobs-secret",
          "resolve-secret",
        ]);
    },
  );
  test(
    mode + " hands off a comment and a page and notifies people",
    async () => {
      const { tab, mate, runtime, proxy } = await editingTeam(mode);
      const chatId = await newChat(tab, { runtime }, "handoff");
      const turn = await turnEnded(
        tab,
        chatId,
        sendMessage(tab, chatId, "private prompt"),
      );
      assert.equal(turn.status, "finished");
      await eventually(
        () =>
          new Set(
            mate
              .of("thread.changed")
              .filter((m) =>
                m.thread.comments.some((c) => c.body === "I replied"),
              )
              .map((m) => m.thread.id),
          ).size === 2,
        "both handoffs",
      );
      await mate.wait(
        "inbox.changed",
        (m) =>
          m.items.filter(({ item }) => item.kind === "mention").length >= 2,
      );
      if (proxy)
        checkedFrames(proxy, tab, mate, ["open-secret", "reply-secret"]);
    },
  );
  test(
    mode +
      " sends comments and mentions to the owner's agent in the team thread",
    async () => {
      const { tab, mate, runtime, pageId, proxy } = await editingTeam(mode);
      const threadId = randomUUID();
      const agent = { agent: "notes", runtimeId: runtime.id };
      const target = { kind: "agent" as const, id: "notes" };
      const body = mentionMarkdown("Notes", target);
      tab.send({
        type: "comment.create",
        threadId,
        pageId,
        commentId: randomUUID(),
        anchor: { quote: "Ship", before: "", after: "" },
        body: "Please reply",
        toAgent: { agent },
      });
      const first = await mate.wait(
        "thread.changed",
        (m) => m.thread.id === threadId && m.thread.comments.length === 2,
      );
      const reply = first.thread.comments[1];
      assert.equal(reply?.author.kind, "agent");
      assert.equal(reply.body, "I replied");
      if (proxy) {
        assert.equal(first.thread.comments[0]?.sentTo, undefined);
        const sent = tab
          .of("thread.changed")
          .find((m) => m.thread.id === threadId)?.thread.comments[0]?.sentTo;
        assert.ok(sent);
        const request = proxy.frames.find(
          (f) => f.out && f.text.includes('"kind":"post"'),
        );
        assert.ok(request);
        for (const link of proxy.links.values()) link.send(request.text);
      }
      tab.send({
        type: "comment.reply",
        threadId,
        pageId,
        commentId: randomUUID(),
        body,
        toAgent: null,
      });
      await mate.wait(
        "thread.changed",
        (m) => m.thread.id === threadId && m.thread.comments.length === 4,
      );
      await tab.wait("inbox.changed", (m) =>
        m.items.some(
          ({ item }) => item.kind === "reply" && item.threadId === threadId,
        ),
      );
      tab.send({ type: "seen.mark", target: { kind: "page", pageId } });
      const mentionId = "a1b2c3d4";
      tab.send({
        type: "page.steps",
        pageId,
        clientId: tab.clientId,
        version: tab.of("page.snapshot")[0]?.version ?? 0,
        steps: [
          {
            stepType: "replace",
            from: 1,
            to: 1,
            slice: {
              content: [
                {
                  type: "text",
                  text: "@Notes",
                  marks: [
                    {
                      type: "link",
                      attrs: { href: mentionHref(target, mentionId) },
                    },
                  ],
                },
              ],
            },
          },
        ],
      });
      await tab.wait("page.steps", (m) => m.clientId === tab.clientId);
      const text = "@Notes sort the table";
      tab.send({ type: "mention.send", pageId, mentionId, text });
      await mate.wait(
        "thread.changed",
        (m) =>
          m.thread.id !== threadId &&
          m.thread.comments.some((c) => c.body === "I replied"),
      );
      if (mode === "local") {
        for (const { chat } of tab.of("chat.changed"))
          tab.send({ type: "chat.open", chatId: chat.id });
        await tab.wait("chat.opened", (m) => JSON.stringify(m).includes(text));
      }
      if (proxy) checkedFrames(proxy, tab, mate, ["reply-secret"]);
    },
  );
}

for (const halfOpen of [false, true]) {
  test(`local writes during a ${halfOpen ? "half-open " : ""}disconnect reach the team once and undo together`, async () => {
    const { tab, mate, proxy, team, runtime } = await editingTeam("local");
    assert.ok(proxy);
    proxy.halfOpen = halfOpen;
    const chatId = await newChat(tab, { runtime }, "reconnect");
    const turnId = sendMessage(tab, chatId, "private prompt");
    await mate.wait("page.steps", (m) =>
      JSON.stringify(m.steps).includes("Before"),
    );
    proxy.links.get("/runtime")?.terminate();
    const turn = await turnEnded(tab, chatId, turnId);
    assert.equal(turn.status, "finished");
    assert.equal(
      turn.parts.filter((p) => p.kind === "edit" && p.status === "applied")
        .length,
      2,
    );
    const file = () => readFile(join(team.folder, "Roadmap.md"), "utf8");
    await eventually(
      async () => (await file()).includes("After reconnect."),
      "offline edit",
    );
    assert.equal(mate.of("page.steps").length, 2);
    tab.send({ type: "chat.undo", chatId, turnId, editId: null });
    await tab.wait("chat.event", (m) => m.event.type === "turn.undone");
    await eventually(
      async () => (await file()).includes("Ship the editor."),
      "whole turn undone",
    );
    checkedFrames(proxy, tab, mate, []);
  });
}

test("team content and replayed requests cannot start a local agent", async () => {
  const { tab, mate, proxy, pageId } = await editingTeam("local");
  assert.ok(proxy);
  const body = mentionMarkdown("Notes", { kind: "agent", id: "notes" });
  mate.send({
    type: "comment.create",
    pageId,
    threadId: randomUUID(),
    commentId: randomUUID(),
    anchor: { quote: "Ship", before: "", after: "" },
    body,
    toAgent: null,
  });
  const changed = await tab.wait("thread.changed");
  const thread = changed.thread;
  const comment = thread.comments[0];
  assert.ok(comment);
  const owner = tab
    .of("people.listed")[0]
    ?.people.find((p) => p.name !== "Sam");
  assert.ok(owner);
  comment.author = { kind: "person", ...owner };
  const fake = {
    v: 1,
    type: "inbox.changed",
    chats: [],
    pages: [pageId],
    items: [
      {
        unread: true,
        item: {
          kind: "mention",
          pageId,
          threadId: thread.id,
          id: "fake",
          by: owner.name,
          text: body,
          at: comment.createdAt,
        },
      },
    ],
  };
  const steps = {
    v: 1,
    type: "page.steps",
    pageId,
    clientId: tab.clientId,
    version: 0,
    steps: [
      {
        stepType: "replace",
        from: 1,
        to: 1,
        slice: {
          content: [
            {
              type: "text",
              text: "@Notes",
              marks: [
                { type: "link", attrs: { href: "mention:agent/notes#copied" } },
              ],
            },
          ],
        },
      },
    ],
  };
  for (const message of [
    changed,
    {
      ...changed,
      type: "threads.listed",
      thread: undefined,
      threads: [thread],
    },
    fake,
    steps,
    {
      v: 1,
      type: "comment.reply",
      body,
      pageId,
      commentId: comment.id,
      threadId: thread.id,
      toAgent: null,
    },
  ]) {
    for (const link of proxy.links.values()) link.send(JSON.stringify(message));
  }
  await tab.wait("inbox.changed", (m) =>
    m.items.some(({ item }) => item.id === "fake"),
  );
  await sleep(150);
  assert.equal(tab.of("chat.changed").length, 0);
  checkedFrames(proxy, tab, mate, []);
});

test("an applied write whose receipt was lost is not repeated", async () => {
  const { tab, mate, proxy, runtime } = await editingTeam("local");
  assert.ok(proxy);
  let lost = false;
  proxy.drop = (text) => {
    if (lost || !text.includes('"outcome":"applied"')) return false;
    lost = true;
    return true;
  };
  const chatId = await newChat(tab, { runtime }, "acp");
  const turn = await turnEnded(
    tab,
    chatId,
    sendMessage(tab, chatId, "private prompt"),
  );
  assert.ok(lost);
  assert.equal(turn.status, "finished");
  assert.equal(mate.of("page.steps").length, 1);
  assert.equal(
    proxy.frames.filter((f) => f.out && f.text.includes('"kind":"write"'))
      .length,
    2,
  );
  checkedFrames(proxy, tab, mate, []);
});
test("a preview resumes across a disconnect", async () => {
  const { tab, mate, proxy, runtime } = await editingTeam("local");
  assert.ok(proxy);
  const chatId = await newChat(tab, { runtime }, "stream");
  const turnId = sendMessage(tab, chatId, "private prompt");
  await mate.wait("preview.text");
  proxy.links.get("/runtime")?.terminate();
  const turn = await turnEnded(tab, chatId, turnId);
  assert.equal(turn.status, "finished");
  assert.equal(mate.of("page.steps").length, 1);
  assert.equal(mate.of("preview.started").length, 2);
  checkedFrames(proxy, tab, mate, []);
});
test("local binary files use the authenticated mirror upload", async () => {
  const { tab, team, runtime } = await editingTeam("local", true);
  const chatId = await newChat(tab, { runtime }, "photo");
  await turnEnded(tab, chatId, sendMessage(tab, chatId));
  await eventually(
    async () =>
      (await readFile(join(team.folder, "image.png"), "utf8").catch(
        () => "",
      )) === "PNG\u0000bytes",
    "binary upload",
  );
});
