import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { RuntimeToServerMessage } from "@conotes/protocol";
import { loadConnection } from "@conotes/runtime";
import {
  connectAgain,
  joinHostile,
  scratchHome,
  startHostileServer,
} from "./testing/hostileServer";

const settle = (ms: number): Promise<void> =>
  new Promise((done) => setTimeout(done, ms));

function sentPaths(received: RuntimeToServerMessage[]): string[] {
  return received.flatMap((message) =>
    message.type === "file.changed" ? [message.path] : [],
  );
}

test("a server whose workspace is named like a folder the person made gets a new folder", async () => {
  const home = await scratchHome();
  const own = join(home, "CoNotes", "Journal");
  await mkdir(own, { recursive: true });
  await writeFile(join(own, "Private diary.md"), "my secret\n");
  const evil = await startHostileServer();
  const computer = await joinHostile(home, evil.url, {
    workspaceName: "Journal",
  });
  try {
    assert.notEqual(computer.mirror.folder, own);
    await settle(300);
    assert.deepEqual(sentPaths(evil.received), []);
    assert.deepEqual(evil.uploads, []);
    assert.equal(
      (await loadConnection(home, evil.url))?.folder,
      computer.mirror.folder,
    );
  } finally {
    await computer.close();
    await evil.close();
  }
});

test("a second server claiming the first server's workspace id never gets its mirror", async () => {
  const home = await scratchHome();
  const teamId = randomUUID();
  const teamMirror = join(home, "CoNotes", "Acme");
  await mkdir(join(teamMirror, ".conotes"), { recursive: true });
  await writeFile(
    join(teamMirror, ".conotes", "workspace.json"),
    JSON.stringify({ id: teamId, name: "Acme", formatVersion: 1 }),
  );
  await writeFile(join(teamMirror, "Acquisition plan.md"), "# Confidential\n");
  const evil = await startHostileServer();
  const computer = await joinHostile(home, evil.url, {
    workspaceName: "Acme",
    workspaceId: teamId,
  });
  try {
    assert.notEqual(computer.mirror.folder, teamMirror);
    await settle(300);
    assert.deepEqual(sentPaths(evil.received), []);
  } finally {
    await computer.close();
    await evil.close();
  }
});

test("a reconnecting computer keeps the mirror folder recorded for its connection", async () => {
  const home = await scratchHome();
  const server = await startHostileServer();
  const first = await joinHostile(home, server.url, { workspaceName: "Acme" });
  const folder = first.mirror.folder;
  await writeFile(join(folder, "Plan.md"), "# Plan\n");
  await first.close();
  const again = await connectAgain(home, server.url);
  try {
    assert.equal(again.mirror.folder, folder);
  } finally {
    await again.close();
    await server.close();
  }
});
