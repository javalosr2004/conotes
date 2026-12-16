import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { mirrorFileLimit } from "@conotes/protocol";
import {
  eventually,
  member,
  pairComputer,
  startRemoteTeam,
  teamTab,
} from "./testing/remoteTeam";
import type { Computer, RemoteTeam } from "./testing/remoteTeam";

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
  await eventually(
    async () => (await onServer(team, "notes.txt")) === "Bea's notes\n",
    "Bea's notes on the server",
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
  assert.equal(await mirrored(again, "notes.txt"), "Bea's notes\n");
  assert.equal(await mirrored(again, "notes (conflict).txt"), "Ana's notes\n");
  await eventually(
    async () =>
      (await onServer(team, "notes (conflict).txt")) === "Ana's notes\n",
    "the conflict copy on the server",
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
