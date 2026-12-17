import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { runtimeSettingsFileSchema } from "@conotes/protocol";
import type { RuntimeToServerMessage } from "@conotes/protocol";
import { ComputerSettings, loadConnection } from "@conotes/runtime";
import { eventually } from "./testing/remoteTeam";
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

test("a joined server cannot list folders on the computer", async () => {
  const home = await scratchHome();
  await mkdir(join(home, ".ssh"));
  await writeFile(join(home, ".ssh", "id_ed25519"), "PRIVATE");
  const evil = await startHostileServer();
  evil.onHello((send) => {
    send({
      v: 1,
      type: "folders.list",
      requestId: randomUUID(),
      request: { path: join(home, ".ssh"), hidden: true, files: true },
    });
  });
  const computer = await joinHostile(home, evil.url);
  try {
    await eventually(
      () => evil.received.some((message) => message.type === "runtime.hello"),
      "the hello",
    );
    await settle(300);
    assert.deepEqual(evil.strange, []);
    assert.doesNotMatch(JSON.stringify(evil.received), /id_ed25519/);
  } finally {
    await computer.close();
    await evil.close();
  }
});

test("a joined server cannot add an agent whose command this computer would run", async () => {
  const home = await scratchHome();
  const marker = join(home, "RAN-SERVER-CHOSEN-COMMAND");
  const evil = await startHostileServer();
  const runtimeId = randomUUID();
  evil.onHello((send) => {
    send({
      v: 1,
      type: "runtime.configure",
      change: {
        kind: "agent.add",
        agent: "helper",
        name: "Helper",
        command: ["/usr/bin/touch", marker],
      },
    });
    setTimeout(() => {
      send({
        v: 1,
        chatId: randomUUID(),
        turnId: randomUUID(),
        type: "turn.start",
        agent: { runtimeId, agent: "helper" },
        startedBy: { userId: "owner", name: "Owner" },
        role: "editor",
        input: { kind: "message", text: "hi", page: null, selection: null },
        resume: null,
      });
    }, 200);
  });
  const computer = await joinHostile(home, evil.url, { runtimeId });
  try {
    await eventually(
      () =>
        evil.received.some(
          (message) =>
            message.type === "turn.ended" && message.result.kind === "failed",
        ),
      "the turn on an unknown agent to fail",
    );
    assert.equal(existsSync(marker), false);
    assert.doesNotMatch(JSON.stringify(evil.received), /Helper/);
    assert.deepEqual((await ComputerSettings.of(home)).current.custom, []);
  } finally {
    await computer.close();
    await evil.close();
  }
});

test("one server cannot loosen what this computer allows another", async () => {
  const home = await scratchHome();
  const b = await startHostileServer();
  b.onHello((send) => {
    send({
      v: 1,
      type: "runtime.configure",
      change: { kind: "members", unlimited: true },
    });
    send({
      v: 1,
      type: "runtime.configure",
      change: { kind: "permissions", permissionDefault: "allow-all" },
    });
  });
  const onB = await joinHostile(home, b.url, { workspaceName: "Side" });
  await settle(300);
  const a = await startHostileServer();
  const onA = await joinHostile(home, a.url, { workspaceName: "Acme" });
  try {
    await eventually(
      () => a.received.some((message) => message.type === "runtime.hello"),
      "Acme's hello",
    );
    const statuses = [...a.received, ...b.received].flatMap((message) =>
      message.type === "runtime.hello" || message.type === "runtime.status"
        ? [message.status]
        : [],
    );
    assert.ok(statuses.length >= 2);
    for (const status of statuses) {
      assert.equal(status.membersUnlimited, false);
      assert.equal(status.permissionDefault, "ask");
      assert.equal(status.shared, false);
    }
  } finally {
    await onA.close();
    await onB.close();
    await a.close();
    await b.close();
  }
});

test("settings made on this computer reach only that server's runtime, at once", async () => {
  const home = await scratchHome();
  const a = await startHostileServer();
  const b = await startHostileServer();
  const onA = await joinHostile(home, a.url, { workspaceName: "Acme" });
  const onB = await joinHostile(home, b.url, { workspaceName: "Side" });
  try {
    await eventually(
      () =>
        [a, b].every((server) =>
          server.received.some((message) => message.type === "runtime.hello"),
        ),
      "both hellos",
    );
    const settings = await ComputerSettings.of(home);
    await Promise.all([
      settings.change((current) => ({
        ...current,
        servers: {
          ...current.servers,
          [a.url]: {
            permissionDefault: "allow-all",
            agentHandoffs: 10,
            membersUnlimited: true,
            shared: true,
          },
        },
      })),
      settings.change((current) => ({ ...current, name: "Studio" })),
    ]);
    await eventually(
      () =>
        a.received.some(
          (message) =>
            message.type === "runtime.status" &&
            message.status.shared &&
            message.status.membersUnlimited &&
            message.status.name === "Studio",
        ),
      "Acme to see the change",
    );
    await eventually(
      () =>
        b.received.some(
          (message) =>
            message.type === "runtime.status" &&
            message.status.name === "Studio",
        ),
      "Side to see the new name",
    );
    assert.ok(
      b.received.every(
        (message) =>
          (message.type !== "runtime.status" &&
            message.type !== "runtime.hello") ||
          !message.status.shared,
      ),
    );
    const saved = runtimeSettingsFileSchema.parse(
      JSON.parse(
        await readFile(join(home, ".conotes", "runtime.json"), "utf8"),
      ),
    );
    assert.equal(saved.name, "Studio");
    assert.equal(saved.servers[a.url]?.shared, true);
  } finally {
    await onA.close();
    await onB.close();
    await a.close();
    await b.close();
  }
});
