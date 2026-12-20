import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { mirrorFileLimit } from "@conotes/protocol";
import type { ScenarioStep } from "@conotes/runtime";
import { sendMessage, turnEnded } from "./testing/agentTabs";
import {
  eventually,
  member,
  pairComputer,
  runtimeSeen,
  startRemoteTeam,
  teamTab,
} from "./testing/remoteTeam";
import type { Computer, RemoteTeam } from "./testing/remoteTeam";
import { rawComputer } from "./testing/rawSocket";

const files = {
  "Plan.md": "# Plan\n\nFirst line.\n\nSecond line.\n",
  "Projects/Launch.md": "# Launch\n\nSoon.\n",
  "notes.txt": "plain notes\n",
  "diagram.html": "<p>diagram</p>\n",
  "photo.png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3, 255, 0]),
};

async function mirrored(
  computer: Computer,
  path: string,
): Promise<string | null> {
  return readFile(join(computer.mirror.folder, path), "utf8").catch(() => null);
}

async function onServer(
  team: RemoteTeam,
  path: string,
): Promise<string | null> {
  return readFile(join(team.folder, path), "utf8").catch(() => null);
}

async function stateFiles(computer: Computer): Promise<string[]> {
  const entries = await readdir(join(computer.mirror.folder, ".conotes"), {
    recursive: true,
    withFileTypes: true,
  });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) =>
      join(entry.parentPath, entry.name).slice(
        join(computer.mirror.folder, ".conotes").length + 1,
      ),
    );
}

async function teamOfTwo(
  extra: Record<string, string | Buffer> = {},
): Promise<{ team: RemoteTeam; ana: Computer; bea: Computer }> {
  const team = await startRemoteTeam({ ...files, ...extra });
  const ana = await pairComputer(team);
  const { cookie } = await member(team, "editor", "Bea");
  const bea = await pairComputer(team, { cookie });
  return { team, ana, bea };
}

test("a paired computer mirrors what its owner can open, never the server's own records", async () => {
  const team = await startRemoteTeam(files);
  const owner = await teamTab(team, team.ownerCookie);
  owner.send({ type: "page.trash", path: "Projects/Launch.md" });
  await owner.wait("tree.changed");
  const ana = await pairComputer(team);
  assert.equal(ana.mirror.folder, join(ana.home, "CoNotes", "Team notes"));
  assert.match((await mirrored(ana, "Plan.md")) ?? "", /First line\./);
  assert.equal(await mirrored(ana, "notes.txt"), "plain notes\n");
  assert.equal(await mirrored(ana, "diagram.html"), "<p>diagram</p>\n");
  assert.deepEqual(
    await readFile(join(ana.mirror.folder, "photo.png")),
    files["photo.png"],
  );
  assert.equal(await mirrored(ana, "Projects/Launch.md"), null);
  const state = await stateFiles(ana);
  assert.ok(state.includes("workspace.json"), state.join(", "));
  for (const path of state) {
    assert.match(
      path,
      /^(workspace\.json|order\.json|threads\/|jobs\/|chats\/)/,
    );
  }
});

test("edits travel between mirrors live, both ways", async () => {
  const { team, ana, bea } = await teamOfTwo();
  await writeFile(join(bea.mirror.folder, "notes.txt"), "from Bea\n");
  await eventually(
    async () => (await mirrored(ana, "notes.txt")) === "from Bea\n",
    "Bea's plain edit on Ana's computer",
  );
  assert.equal(await onServer(team, "notes.txt"), "from Bea\n");
  const plan = (await mirrored(ana, "Plan.md")) ?? "";
  await writeFile(
    join(ana.mirror.folder, "Plan.md"),
    plan.replace("Second line.", "Second line, by Ana."),
  );
  await eventually(
    async () => (await mirrored(bea, "Plan.md"))?.includes("by Ana") === true,
    "Ana's page edit on Bea's computer",
  );
  await writeFile(join(bea.mirror.folder, "Ideas.md"), "# Ideas\n\nMore.\n");
  await eventually(
    async () => (await mirrored(ana, "Ideas.md"))?.includes("More.") === true,
    "Bea's new page on Ana's computer",
  );
  await rm(join(ana.mirror.folder, "diagram.html"));
  await eventually(
    async () => (await mirrored(bea, "diagram.html")) === null,
    "Ana's removal on Bea's computer",
  );
});

test("a computer catches up after being offline and uploads what changed meanwhile", async () => {
  const { team, ana, bea } = await teamOfTwo();
  await ana.close();
  await writeFile(join(bea.mirror.folder, "notes.txt"), "changed while away\n");
  await writeFile(join(bea.mirror.folder, "New.md"), "# New\n\nHello.\n");
  await rm(join(bea.mirror.folder, "diagram.html"));
  await eventually(
    async () =>
      (await onServer(team, "diagram.html")) === null &&
      (await onServer(team, "notes.txt")) === "changed while away\n" &&
      (await onServer(team, "New.md")) !== null,
    "Bea's changes on the server",
  );
  await writeFile(join(ana.mirror.folder, "offline.txt"), "written offline\n");
  const again = await pairComputer(team, { home: ana.home });
  assert.equal(again.connection.runtimeId, ana.connection.runtimeId);
  assert.equal(await mirrored(again, "notes.txt"), "changed while away\n");
  assert.match((await mirrored(again, "New.md")) ?? "", /Hello\./);
  assert.equal(await mirrored(again, "diagram.html"), null);
  await eventually(
    async () => (await mirrored(bea, "offline.txt")) === "written offline\n",
    "the offline file on Bea's computer",
  );
});

test("offline edits never overwrite newer server changes", async () => {
  const { team, ana, bea } = await teamOfTwo();
  await ana.close();
  const plan = (await mirrored(bea, "Plan.md")) ?? "";
  await writeFile(
    join(bea.mirror.folder, "Plan.md"),
    plan.replace("First line.", "First line, by Bea."),
  );
  await writeFile(join(bea.mirror.folder, "notes.txt"), "Bea's notes\n");
  await writeFile(join(bea.mirror.folder, "photo.png"), Buffer.from([0, 66]));
  await eventually(
    async () =>
      (await onServer(team, "notes.txt")) === "Bea's notes\n" &&
      (await readFile(join(team.folder, "photo.png")))[1] === 66,
    "Bea's notes and photo on the server",
  );
  await eventually(
    async () => (await onServer(team, "Plan.md"))?.includes("by Bea") === true,
    "Bea's page edit on the server",
  );
  const offline = (await mirrored(ana, "Plan.md")) ?? "";
  await writeFile(
    join(ana.mirror.folder, "Plan.md"),
    offline.replace("Second line.", "Second line, by Ana."),
  );
  await writeFile(join(ana.mirror.folder, "notes.txt"), "Ana's notes\n");
  await writeFile(join(ana.mirror.folder, "photo.png"), Buffer.from([0, 65]));
  const again = await pairComputer(team, { home: ana.home });
  const merged = (text: string | null): boolean =>
    text?.includes("by Bea") === true && text.includes("by Ana");
  await eventually(
    async () => merged(await onServer(team, "Plan.md")),
    "both page edits on the server",
  );
  await eventually(
    async () => merged(await mirrored(again, "Plan.md")),
    "both page edits on Ana's computer",
  );
  await eventually(
    async () =>
      (await onServer(team, "notes (conflict).txt")) === "Ana's notes\n" &&
      (await mirrored(again, "notes (conflict).txt")) === "Ana's notes\n" &&
      (await mirrored(again, "notes.txt")) === "Bea's notes\n",
    "the conflict copy on the server and on Ana's computer",
  );
  assert.equal(await onServer(team, "notes.txt"), "Bea's notes\n");
  const bytes = (folder: string, path: string): Promise<number[] | null> =>
    readFile(join(folder, path)).then(
      (read) => [...read],
      () => null,
    );
  await eventually(
    async () =>
      (await bytes(team.folder, "photo (conflict).png"))?.[1] === 65 &&
      (await bytes(again.mirror.folder, "photo (conflict).png"))?.[1] === 65 &&
      (await bytes(again.mirror.folder, "photo.png"))?.[1] === 66,
    "Ana's photo kept as a conflict copy",
  );
  assert.equal((await bytes(team.folder, "photo.png"))?.[1], 66);
});

test("two computers changing the same plain file at once: the server keeps the first and the second becomes a conflict copy", async () => {
  const team = await startRemoteTeam({ "notes.txt": "base\n" });
  const ana = await rawComputer(team);
  const bea = await rawComputer(team);
  const owner = await teamTab(team, team.ownerCookie);
  await eventually(
    () =>
      runtimeSeen(owner, ana.runtimeId)?.online === true &&
      runtimeSeen(owner, bea.runtimeId)?.online === true,
    "both computers online",
  );
  const edit = (content: string) => ({
    v: 1,
    type: "file.changed",
    path: "notes.txt",
    baseVersion: null,
    content,
    before: "base\n",
  });
  ana.raw.send(edit("base\nAna's line\n"));
  await eventually(
    async () => (await onServer(team, "notes.txt")) === "base\nAna's line\n",
    "Ana's edit on the server",
  );
  bea.raw.send(edit("base\nBea's line\n"));
  await eventually(
    async () =>
      (await onServer(team, "notes (conflict).txt")) === "base\nBea's line\n",
    "Bea's edit kept as a conflict copy",
  );
  assert.equal(await onServer(team, "notes.txt"), "base\nAna's line\n");
  await eventually(
    () =>
      bea.raw.texts.some(
        (text) => text.includes('"file.update"') && text.includes("Ana's line"),
      ),
    "the server's version sent back to Bea",
  );
});

test("an upload keeps the server's file unless it was based on it", async () => {
  const team = await startRemoteTeam({ "data.bin": Buffer.from([0, 1]) });
  const ana = await pairComputer(team);
  const put = (base: string | null, bytes: number[]) =>
    fetch(`${team.url}/files/${team.workspaceId}/data.bin`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${ana.connection.token}`,
        ...(base === null ? {} : { "X-CoNotes-Base": base }),
      },
      body: Buffer.from(bytes),
    });
  const sha = (bytes: number[]): string =>
    createHash("sha256").update(Buffer.from(bytes)).digest("hex");
  assert.equal((await put("not a hash", [9])).status, 400);
  assert.equal((await put(sha([0, 1]), [0, 1, 2])).status, 200);
  assert.deepEqual(
    await readFile(join(team.folder, "data.bin")),
    Buffer.from([0, 1, 2]),
  );
  assert.equal((await put(sha([0, 1]), [7])).status, 200);
  assert.equal(await (await put(null, [8])).text(), "data (conflict 2).bin");
  assert.deepEqual(
    await readFile(join(team.folder, "data.bin")),
    Buffer.from([0, 1, 2]),
  );
  assert.deepEqual(
    await readFile(join(team.folder, "data (conflict).bin")),
    Buffer.from([7]),
  );
  assert.deepEqual(
    await readFile(join(team.folder, "data (conflict 2).bin")),
    Buffer.from([8]),
  );
  assert.equal((await put(null, [5])).status, 200);
  assert.equal((await put(sha([0, 1, 2]), [0, 1, 2, 3])).status, 200);
  assert.deepEqual(
    await readFile(join(team.folder, "data.bin")),
    Buffer.from([0, 1, 2, 3]),
  );
});

test("files over the size limit are listed and fetched on demand", async () => {
  const big = randomBytes(mirrorFileLimit + 1);
  const team = await startRemoteTeam({ "big.bin": big, "Plan.md": "# Plan\n" });
  const ana = await pairComputer(team);
  assert.equal(await mirrored(ana, "big.bin"), null);
  await ana.mirror.fetchLarge("big.bin");
  assert.deepEqual(await readFile(join(ana.mirror.folder, "big.bin")), big);
  await writeFile(join(ana.mirror.folder, "huge.bin"), big);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(
    await stat(join(team.folder, "huge.bin")).catch(() => null),
    null,
  );
});

test("a computer that keeps asking to catch up without reading cannot grow the server's memory", async () => {
  const big = `${"x".repeat(99)}\n`.repeat(100_000);
  const team = await startRemoteTeam({ "big.txt": big });
  const { raw, runtimeId } = await rawComputer(team);
  const owner = await teamTab(team, team.ownerCookie);
  await eventually(
    () => runtimeSeen(owner, runtimeId)?.online === true,
    "the computer online",
  );
  raw.socket.pause();
  const before = process.memoryUsage().rss;
  for (let ask = 0; ask < 100; ask += 1) {
    raw.send({ v: 1, type: "mirror.since", seq: 0, epoch: null });
  }
  await new Promise((resolve) => setTimeout(resolve, 6000));
  const grownMb = (process.memoryUsage().rss - before) / 1024 / 1024;
  assert.ok(grownMb < 150, `the server grew by ${grownMb.toFixed(0)} MB`);
});

async function quickEdits(
  path: string,
  files: Record<string, string>,
  edits: { oldText: string; newText: string }[],
  first: (team: RemoteTeam, ana: Computer) => Promise<void> = () =>
    Promise.resolve(),
) {
  const team = await startRemoteTeam(files);
  const steps: ScenarioStep[] = [
    ...edits.map((edit, index): ScenarioStep => ({
      type: "toolCall",
      toolCallId: `edit-${String(index)}`,
      title: `Edit ${path}`,
      kind: "edit",
      locations: [{ path }],
      content: [{ type: "diff", path, ...edit }],
    })),
    ...edits.map((edit): ScenarioStep => ({ type: "editFile", path, ...edit })),
    ...edits.map((_, index): ScenarioStep => ({
      type: "toolCallUpdate",
      toolCallId: `edit-${String(index)}`,
      status: "completed",
    })),
    { type: "pause", ms: 300 },
    { type: "text", text: "Drew a beaver." },
  ];
  const ana = await pairComputer(team, {
    agents: { claude: { directWrites: true, scenario: { steps } } },
  });
  await first(team, ana);
  const owner = await teamTab(team, team.ownerCookie);
  const chatId = randomUUID();
  owner.send({
    type: "chat.create",
    chatId,
    agent: { runtimeId: ana.connection.runtimeId, agent: "claude" },
  });
  await owner.wait("chat.changed", (message) => message.chat.id === chatId);
  owner.send({ type: "chat.open", chatId });
  await owner.wait("chat.opened", (message) => message.chatId === chatId);
  const joined = await owner.wait("workspace.joined");
  const before = joined.tree.find((entry) => entry.path === path)?.version;
  await turnEnded(owner, chatId, sendMessage(owner, chatId, "Draw a beaver"));
  return { team, ana, owner, before };
}

test("an agent's two quick edits of a plain file on its computer land as one file, with no conflict copy, and reach the browser", async () => {
  const path = "Space/space.svg";
  const drawing =
    '<svg viewBox="0 0 10 10"><text>SUN</text><text>1 star</text></svg>\n';
  const edits = [
    { oldText: "SUN", newText: "BEAVER" },
    { oldText: "1 star", newText: "1 beaver" },
  ];
  const { team, ana, owner, before } = await quickEdits(
    path,
    { "Space.md": "# Space\n", [path]: drawing },
    edits,
  );
  assert.ok(before !== undefined);
  const drawn = drawing.replace("SUN", "BEAVER").replace("1 star", "1 beaver");
  await eventually(
    async () =>
      (await onServer(team, path)) === drawn &&
      (await mirrored(ana, path)) === drawn,
    "both edits on the server and the computer",
  );
  assert.deepEqual(await readdir(join(team.folder, "Space")), ["space.svg"]);
  assert.deepEqual(await readdir(join(ana.mirror.folder, "Space")), [
    "space.svg",
  ]);
  await owner.wait("tree.changed", (message) =>
    message.changes.some(
      (change) =>
        change.kind === "upserted" &&
        change.entry.path === path &&
        change.entry.version !== before,
    ),
  );
});

test("an agent's quick edits inside one block of a page on its computer leave one block", async () => {
  const path = "Space.md";
  const page =
    '# Space\n\n```svg\n<svg viewBox="0 0 10 10"><text>SUN</text><text>1 star</text><g/></svg>\n```\n\nAfter.\n';
  const edits = [
    { oldText: "SUN", newText: "BEAVER" },
    { oldText: "1 star", newText: "1 beaver" },
    { oldText: "<g/>", newText: "<g><path/></g>" },
  ];
  const { team, ana } = await quickEdits(
    path,
    { [path]: page.replace("After.", "Before.") },
    edits,
    async (team, ana) => {
      await eventually(
        async () => (await mirrored(ana, path)) !== null,
        "the page on the computer",
      );
      await writeFile(join(ana.mirror.folder, path), page);
      await eventually(
        async () =>
          (await mirrored(ana, path))?.includes("id:") === true &&
          (await mirrored(ana, path)) === (await onServer(team, path)),
        "the page saved by the server and sent back",
      );
    },
  );
  const drawn = edits.reduce(
    (text, { oldText, newText }) => text.replace(oldText, newText),
    page,
  );
  const body = (text: string | null) => text?.replace(/^---\n.*?\n---\n+/s, "");
  await eventually(
    async () => body(await onServer(team, path)) === drawn,
    "one drawing with every edit on the server",
  );
  await eventually(
    async () => body(await mirrored(ana, path)) === drawn,
    "one drawing with every edit on the computer",
  );
});
