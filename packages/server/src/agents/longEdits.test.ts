import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Node } from "prosemirror-model";
import { FakeRuntime } from "../testing/fakeRuntime";
import { TestClient, pageIdAt } from "../testing/testClient";
import {
  eventually,
  makeWorkspace,
  readText,
} from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";

const page =
  "## Q1\n\nIntro text. Ship the editor. Outro text.\n\nOther block.\n";
const never = { saveDelayMs: 600_000, snapshotDelayMs: 600_000 };

function after(needle: string, offset = needle.length): (doc: Node) => number {
  return (doc) => {
    let found = -1;
    doc.descendants((node, pos) => {
      const at = node.isText ? (node.text ?? "").indexOf(needle) : -1;
      if (found === -1 && at !== -1) found = pos + at + offset;
    });
    if (found === -1) throw new Error(`No ${needle} in the page`);
    return found;
  };
}

const typing = {
  inside: { at: after("Ship ", 5), text: "BEST " },
  before: { at: after("Intro", 5), text: " BEFORE" },
  after: { at: after("Outro", 5), text: " AFTER" },
} as const;

const expected: Record<string, string> = {
  "replace inside":
    "Q1\nIntro text. REPLACED. Outro text.\nOther block, typed.",
  "replace before":
    "Q1\nIntro BEFORE text. REPLACED. Outro text.\nOther block, typed.",
  "replace after":
    "Q1\nIntro text. REPLACED. Outro AFTER text.\nOther block, typed.",
  "after inside":
    "Q1\nIntro text. Ship BEST the editor.REPLACED. Outro text.\nOther block, typed.",
  "after before":
    "Q1\nIntro BEFORE text. Ship the editor.REPLACED. Outro text.\nOther block, typed.",
  "after after":
    "Q1\nIntro text. Ship the editor.REPLACED. Outro AFTER text.\nOther block, typed.",
};

for (const mode of ["replace", "after"] as const) {
  for (const where of ["inside", "before", "after"] as const) {
    test(`a long edit in ${mode} mode keeps the text around it when a person types ${where} it`, async () => {
      const folder = await makeWorkspace({ "Roadmap.md": page });
      const host = await WorkspaceHost.open(folder, never);
      const runtime = await FakeRuntime.attach(host, {
        userId: "local",
        name: "Ana",
      });
      const ana = new TestClient(host, "ana");
      await ana.joined;
      await ana.open(pageIdAt(host, "Roadmap.md"));
      const chatId = randomUUID();
      const turnId = randomUUID();
      const address = { v: 1, chatId, turnId } as const;
      await ana.request({
        v: 1,
        type: "chat.create",
        chatId,
        agent: { runtimeId: runtime.id, agent: "fake" },
      });
      await ana.request({
        v: 1,
        type: "chat.send",
        chatId,
        turnId,
        text: "Go",
        context: null,
      });
      await runtime.waitFor("turn.start");
      await runtime.receive({
        ...address,
        type: "edit.start",
        editId: "long-1",
        path: "Roadmap.md",
        find: "Ship the editor.",
        mode,
      });
      await runtime.waitFor("edit.opened");
      await runtime.receive({
        ...address,
        type: "edit.chunk",
        editId: "long-1",
        delta: "REPLACED.",
      });
      ana.type(typing[where].text, typing[where].at);
      ana.type(", typed", after("Other block", 11));
      await ana.pushUntilConfirmed();
      await runtime.receive({
        ...address,
        type: "edit.end",
        editId: "long-1",
        closedBy: "edit_end",
      });
      assert.equal(ana.text(), expected[`${mode} ${where}`]);
      await host.close();
    });
  }
}

async function turnWith(files: Record<string, string>) {
  const folder = await makeWorkspace(files);
  const host = await WorkspaceHost.open(folder, never);
  const runtime = await FakeRuntime.attach(host, {
    userId: "local",
    name: "Ana",
  });
  const ana = new TestClient(host, "ana");
  await ana.joined;
  const chatId = randomUUID();
  const turnId = randomUUID();
  await ana.request({
    v: 1,
    type: "chat.create",
    chatId,
    agent: { runtimeId: runtime.id, agent: "fake" },
  });
  await ana.request({
    v: 1,
    type: "chat.send",
    chatId,
    turnId,
    text: "Go",
    context: null,
  });
  await runtime.waitFor("turn.start");
  const address = { v: 1, chatId, turnId } as const;
  const start = async (editId: string, path: string, find?: string) => {
    await runtime.receive({
      ...address,
      type: "edit.start",
      editId,
      path,
      ...(find === undefined ? {} : { find }),
      mode: "replace",
    });
    return eventually(
      () =>
        runtime.sent.flatMap((message) =>
          message.type === "edit.opened" && message.editId === editId
            ? ["opened"]
            : message.type === "edit.refused" && message.editId === editId
              ? [message.error]
              : [],
        )[0],
    );
  };
  const write = async (editId: string, delta: string) => {
    await runtime.receive({ ...address, type: "edit.chunk", editId, delta });
    await runtime.receive({
      ...address,
      type: "edit.end",
      editId,
      closedBy: "edit_end",
    });
    return (
      await runtime.waitFor(
        "file.result",
        (message) => message.by.editId === editId,
      )
    ).result;
  };
  return { folder, host, start, write };
}

test("a long edit that cannot open or commit always answers the agent", async () => {
  const { folder, host, start, write } = await turnWith({
    "Roadmap.md": page,
    "Projects/Plan.md": "# Plan\n",
  });
  assert.equal(await start("folder", "Projects"), "Projects is not a file");
  assert.equal(await start("file", "notes/new.txt"), "opened");
  await writeFile(join(folder, "notes"), "A file where a folder was.\n");
  assert.equal((await write("file", "Text.")).kind, "rejected");
  assert.equal(await readText(folder, "notes"), "A file where a folder was.\n");
  await host.close();
});

test("a long edit of a plain file whose find text changed meanwhile is rejected, not appended", async () => {
  const { folder, host, start, write } = await turnWith({
    "plan.svg": '<svg><rect id="a"/></svg>\n',
  });
  assert.equal(await start("moved", "plan.svg", '<rect id="a"/>'), "opened");
  const changed = '<svg><rect id="b"/></svg>\n';
  await writeFile(join(folder, "plan.svg"), changed);
  const result = await write("moved", '<circle r="3"/>');
  assert.equal(result.kind, "rejected");
  assert.equal(await readText(folder, "plan.svg"), changed);
  await host.close();
});

test("a long edit through a link into .conotes or out of the workspace is refused", async () => {
  const { folder, host, start } = await turnWith({ "Roadmap.md": page });
  const outside = await mkdtemp(join(tmpdir(), "conotes-outside-"));
  await symlink(outside, join(folder, "away"));
  await symlink(join(folder, ".conotes"), join(folder, "state"));
  assert.equal(
    await start("away", "away/escaped.txt"),
    "away/escaped.txt is outside the workspace",
  );
  assert.match(await start("state", "state/favorites.json"), /\.conotes/);
  assert.match(await start("turns", "state/history/turns/x.json"), /\.conotes/);
  await assert.rejects(readFile(join(outside, "escaped.txt")));
  await host.close();
});
