import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { Access } from "@conotes/core";
import type { Role } from "@conotes/protocol";
import { FakeRuntime } from "../testing/fakeRuntime";
import { TestClient, pageIdAt } from "../testing/testClient";
import { makeWorkspace, readText } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";

const quick = { saveDelayMs: 20, snapshotDelayMs: 600_000 };

async function setup(
  files: Record<string, string>,
  accessOf?: (userId: string) => Access,
) {
  const folder = await makeWorkspace(files);
  const roles = new Map<string, Role>([
    ["ana", "editor"],
    ["ben", "editor"],
  ]);
  const host = await WorkspaceHost.open(folder, {
    ...quick,
    accessOf:
      accessOf ??
      ((userId) => ({ role: roles.get(userId) ?? null, pages: [] })),
  });
  const runtime = await FakeRuntime.attach(host, {
    userId: "ana",
    name: "Ana",
  });
  const startTurn = async (userId: string, text = "Tidy up") => {
    const client = new TestClient(host, randomUUID(), userId, userId);
    await client.joined;
    const chatId = randomUUID();
    const turnId = randomUUID();
    await client.request({
      v: 1,
      type: "chat.create",
      chatId,
      agent: { runtimeId: runtime.id, agent: "fake" },
    });
    await client.request({
      v: 1,
      type: "chat.send",
      chatId,
      turnId,
      text,
      context: null,
    });
    await runtime.waitFor("turn.start", (sent) => sent.turnId === turnId);
    const tool = async (name: string, input: Record<string, unknown> = {}) => {
      const requestId = randomUUID();
      await runtime.receive({
        v: 1,
        type: "tool.call",
        chatId,
        turnId,
        requestId,
        name,
        input,
      });
      const { text, isError } = await runtime.waitFor(
        "tool.result",
        (sent) => sent.requestId === requestId,
      );
      return { text, isError };
    };
    const say = async (delta: string) => {
      const address = { v: 1 as const, chatId, turnId };
      await runtime.receive({
        ...address,
        type: "turn.event",
        event: { type: "text.delta", delta },
      });
      await runtime.receive({
        ...address,
        type: "turn.ended",
        result: { kind: "finished", stopReason: "end_turn" },
      });
    };
    return { chatId, tool, say };
  };
  return { folder, host, roles, runtime, startTurn };
}

test("an agent starts a page from a template, with a title, inside another page", async () => {
  const { folder, host, startTurn } = await setup({
    "Templates/Trip.md": "# {{title}}\n\nSee [bags](Trip/Bags.md).\n",
    "Templates/Trip/Bags.md": "Pack for {{title}} on {{date}}\n",
    "Plans.md": "Plans\n",
  });
  const { tool } = await startTurn("ana");
  assert.deepEqual(
    await tool("create_from_template", {
      template: "Templates/Trip.md",
      title: "Lisbon",
      parent: "Plans.md",
    }),
    {
      text: "Created Plans/Lisbon.md.\nInside it:\nPlans/Lisbon/Bags.md",
      isError: false,
    },
  );
  assert.match(
    await readText(folder, "Plans/Lisbon.md"),
    /# Lisbon\n\nSee \[bags\]\(Lisbon\/Bags\.md\)\./,
  );
  assert.match(
    await readText(folder, "Plans/Lisbon/Bags.md"),
    /Pack for Bags on \d{4}-\d\d-\d\d\n/,
  );
  await host.close();
});

test("move_page renames and moves with the links kept, and the trash gives a page back", async () => {
  const { folder, host, startTurn } = await setup({
    "Plan.md": "Plan\n",
    "Plan/Detail.md": "Detail\n",
    "Archive.md": "Old\n",
    "Index.md": "Read [the plan](Plan.md).\n",
  });
  const { tool } = await startTurn("ana");
  const moved = await tool("move_page", {
    path: "Plan.md",
    parent: "Archive.md",
    title: "Plan 2025",
  });
  assert.match(moved.text, /is now Archive\/Plan 2025\.md/);
  await host.idle();
  assert.equal(
    await readText(folder, "Archive/Plan 2025/Detail.md").then((text) =>
      text.endsWith("Detail\n"),
    ),
    true,
  );
  const ana = new TestClient(host, "tab", "Ana", "ana");
  await ana.joined;
  await ana.open(pageIdAt(host, "Index.md"));
  assert.match(
    JSON.stringify(ana.editor().doc.toJSON()),
    /Archive\/Plan%202025\.md/,
  );

  await tool("trash_page", { path: "Archive/Plan 2025.md" });
  assert.ok(!host.entries().some(({ entry }) => entry.title === "Plan 2025"));
  const id = /^([0-9a-f-]{36}): Archive\/Plan 2025\.md/.exec(
    (await tool("list_trash")).text,
  )?.[1];
  assert.deepEqual(await tool("restore_page", { id }), {
    text: "Restored Archive/Plan 2025.md, Archive/Plan 2025/Detail.md.",
    isError: false,
  });
  await host.close();
});

test("page tools follow the person's role and explain what is wrong", async () => {
  const { host, roles, startTurn } = await setup({ "Plan.md": "Plan\n" });
  const { tool } = await startTurn("ana");
  assert.deepEqual(await tool("move_page", { path: "Plan.md" }), {
    text: "Give parent, title or both",
    isError: true,
  });
  assert.deepEqual(await tool("trash_page", { path: "Gone.md" }), {
    text: "Nothing is at Gone.md now",
    isError: true,
  });
  roles.set("ana", "viewer");
  for (const [name, input] of [
    ["trash_page", { path: "Plan.md" }],
    ["move_page", { path: "Plan.md", title: "Mine" }],
    ["list_trash", {}],
  ] as const) {
    assert.deepEqual(
      await tool(name, input),
      { text: "You can only read here", isError: true },
      name,
    );
  }
  assert.ok(host.entries().some(({ entry }) => entry.path === "Plan.md"));
  await host.close();
});

test("an agent reads its person's chats, and only those from the same computer when it is someone else's", async () => {
  const { host, runtime, startTurn } = await setup({ "Plan.md": "Plan\n" });
  await runtime.share(true);
  const first = await startTurn("ana", "Which launch date?");
  await first.say("We chose 12 March.");
  const second = await startTurn("ana", "Remind me");
  assert.match(
    (await second.tool("list_chats")).text,
    new RegExp(first.chatId),
  );
  const read = await second.tool("read_chat", { id: first.chatId });
  assert.match(read.text, /The person: Which launch date\?/);
  assert.match(read.text, /The agent: We chose 12 March\./);

  const ben = await startTurn("ben", "Hello");
  const listed = await ben.tool("list_chats");
  assert.match(listed.text, new RegExp(`^${ben.chatId}: .* \\(this chat\\)$`));
  assert.equal(
    (await ben.tool("read_chat", { id: first.chatId })).isError,
    true,
  );

  const laptop = await FakeRuntime.attach(
    host,
    { userId: "ben", name: "Ben" },
    "bens-laptop",
  );
  const client = new TestClient(host, "ben-tab", "Ben", "ben");
  await client.joined;
  const elsewhere = randomUUID();
  await client.request({
    v: 1,
    type: "chat.create",
    chatId: elsewhere,
    agent: { runtimeId: laptop.id, agent: "fake" },
  });
  assert.doesNotMatch(
    (await ben.tool("list_chats")).text,
    new RegExp(elsewhere),
  );
  await host.close();
});

test("a picture an agent leaves in the folder shows in the app at once", async () => {
  const { folder, host, runtime } = await setup({ "Plan.md": "Plan\n" });
  await mkdir(join(folder, "Plan"));
  await writeFile(join(folder, "Plan/photo.png"), Buffer.from([0, 1, 255]));
  await runtime.receive({ v: 1, type: "file.opaque", path: "Plan/photo.png" });
  assert.ok(
    host.entries().some(({ entry }) => entry.path === "Plan/photo.png"),
  );
  await host.close();
});

test("move_page puts a page among the templates", async () => {
  const { folder, host, startTurn } = await setup({ "Weekly.md": "Week\n" });
  const { tool } = await startTurn("ana");
  const moved = await tool("move_page", {
    path: "Weekly.md",
    parent: "Templates",
  });
  assert.match(moved.text, /is now Templates\/Weekly\.md/);
  assert.match(await readText(folder, "Templates/Weekly.md"), /Week\n$/);
  await host.close();
});

test("a page the person cannot see looks the same to their agent as a missing one", async () => {
  const shared = randomUUID();
  let access: Access = { role: "editor", pages: [] };
  const { host, startTurn } = await setup(
    {
      "Open.md": `---\nid: ${shared}\n---\nOpen\n`,
      "Secret.md": "Secret\n",
    },
    () => access,
  );
  const { tool } = await startTurn("ana");
  access = { role: null, pages: [{ pageId: shared, role: "editor" }] };
  await host.accessChanged("ana");
  for (const path of ["Secret.md", "Missing.md"]) {
    assert.deepEqual(await tool("trash_page", { path }), {
      text: `Nothing is at ${path} now`,
      isError: true,
    });
  }
  await host.close();
});
