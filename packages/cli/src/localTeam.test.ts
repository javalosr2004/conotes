import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { mentionMarkdown } from "@conotes/core";
import {
  clientMessageSchema,
  serverMessageSchema,
  runtimeToServerMessageSchema,
  serverToRuntimeMessageSchema,
} from "@conotes/protocol";
import {
  ComputerSettings,
  nativeCall,
  q2Edit,
  fakeCatalog,
  fakeScenarios,
  fakeWorkspaceFiles,
  pair,
  saveConnection,
  sourceToolBridge,
} from "@conotes/runtime";
import type { ScenarioStep } from "@conotes/runtime";
import { WebSocket } from "ws";
import { serveHome } from "./serve";
import {
  Tab,
  newChat,
  sendMessage,
  passGate,
  turnEnded,
} from "./testing/agentTabs";
import { localKeyFrom } from "./testing/localKey";
import {
  eventually,
  member,
  approve,
  recordTeam,
  startRemoteTeam,
  teamTab,
} from "./testing/remoteTeam";
import type { RemoteTeam } from "./testing/remoteTeam";

async function pairing(team: RemoteTeam, cookie = team.ownerCookie) {
  const home = join(team.root, "home");
  let approval: ReturnType<typeof approve> | undefined;
  const connection = await pair(
    home,
    team.url,
    "Laptop",
    (prompt) => {
      approval = approve(team, cookie, prompt);
    },
    20,
  );
  assert.equal((await approval)?.status, 200);
  return {
    connection,
    home,
    folder: join(home, "CoNotes", connection.workspaceName),
  };
}

function checkedFrames(
  proxy: Awaited<ReturnType<typeof recordTeam>>,
  tab: Tab,
  mate: Tab,
  extra: string[],
): string[] {
  const privateData = new RegExp(
    [
      ...extra,
      ...tab
        .of("chat.event")
        .flatMap((m) =>
          "turnId" in m.event ? [m.chatId, m.event.turnId] : [m.chatId],
        ),
      "private prompt",
      ...tab
        .of("chat.event")
        .flatMap((m) =>
          m.event.type === "session.started" ? [m.event.sessionId] : [],
        ),
    ].join("|"),
  );
  assert.doesNotMatch(JSON.stringify(mate.messages), privateData);
  const types: string[] = [];
  for (const { path, out, text } of proxy.frames) {
    assert.doesNotMatch(text, privateData);
    const raw: unknown = JSON.parse(text);
    if (path === "/runtime") {
      const message = out
        ? runtimeToServerMessageSchema.parse(raw)
        : serverToRuntimeMessageSchema.parse(raw);
      assert.ok(
        (out
          ? [
              "runtime.hello",
              "runtime.status",
              "mirror.since",
              "pageEdit.send",
              "file.changed",
              "file.removed",
              "file.moved",
            ]
          : ["file.update", "file.listed", "mirror.caughtUp", "pageEdit.result"]
        ).includes(message.type),
      );
      if ("status" in message) {
        assert.deepEqual(message.status.agents, []);
        assert.equal(message.status.shared, false);
      }
      assert.doesNotMatch(text, /\.conotes\//);
      types.push(message.type);
    } else {
      assert.equal(path, "/socket");
      const message = out
        ? clientMessageSchema.parse(raw)
        : serverMessageSchema.parse(raw);
      assert.ok(
        (out
          ? [
              "workspace.join",
              "page.subscribe",
              "page.steps",
              "comment.create",
              "comment.reply",
              "thread.resolve",
            ]
          : [
              "preview.started",
              "preview.text",
              "preview.ended",
              "thread.changed",
              "workspace.joined",
              "page.snapshot",
              "page.steps",
              "page.links",
              "myAccess.changed",
              "favorites.changed",
              "people.listed",
              "threads.listed",
              "history.added",
              "tree.changed",
              "presence.changed",
              "page.conflicts",
            ]
        ).includes(message.type),
        message.type,
      );
      types.push(message.type);
    }
  }
  return types;
}
function directed(pageId: string) {
  const common = {
    v: 1,
    pageId,
    threadId: randomUUID(),
    body: "Ask",
    toAgent: null,
  };
  const anchor = { quote: "Ship", before: "", after: "" };
  const agent = { runtimeId: "laptop", agent: "fake" };
  return [
    ...[
      { toAgent: { agent } },
      { body: mentionMarkdown("Fake", { kind: "agent", id: "fake" }) },
    ].flatMap((fields) => [
      {
        ...common,
        ...fields,
        type: "comment.create",
        commentId: randomUUID(),
        anchor,
      },
      { ...common, ...fields, type: "comment.reply", commentId: randomUUID() },
    ]),
    { v: 1, type: "mention.send", pageId, mentionId: randomUUID() },
  ].map((message) => clientMessageSchema.parse(message));
}

test("team steps are live while the chat, agent and approval stay on this computer", async (t) => {
  const team = await startRemoteTeam(fakeWorkspaceFiles);
  const sam = await member(team, "editor", "Sam");
  const mate = await teamTab(team, sam.cookie);
  const pageId = await mate.subscribe("Roadmap.md");
  const paired = await pairing(team);

  const { home } = paired;
  const proxy = await recordTeam(team);
  await saveConnection(
    home,
    { ...paired.connection, folder: paired.folder, server: proxy.url },
    team.url,
  );
  const computer = await ComputerSettings.of(home);
  await computer.change((settings) => ({
    ...settings,
    permissionDefault: "allow-all",
    servers: {
      [team.url]: {
        ...computer.allowedFor(team.url),
        mode: "local",
        shared: true,
      },
    },
  }));
  const app = await serveHome({
    port: 0,
    home,
    webAppFolder: join(team.root, "web"),
    catalog: fakeCatalog(
      { fake: { scenario: fakeScenarios.permission, directWrites: true } },
      join(home, "fake"),
    ),
    toolBridge: sourceToolBridge(),
  });
  team.cleanups.push(app.close);
  const key = await localKeyFrom(app.url);
  const tab = Tab.local(app.url, key, team.sockets);
  const listed = await tab.wait("workspaces.listed");
  assert.equal(listed.workspaces[0]?.id, team.workspaceId);
  await tab.join(team.workspaceId);
  assert.equal(await tab.subscribe("Roadmap.md"), pageId);
  const runtime = await app.runtimeOf(team.workspaceId);
  assert.ok(runtime);
  for (const request of directed(pageId)) {
    const count = tab.of("error").length;
    tab.send(request);
    await eventually(() => tab.of("error").length > count, "local refusal");
    assert.match(tab.of("error")[count]?.message ?? "", /Agent mentions/);
  }
  assert.ok(
    !proxy.frames.some(
      (frame) =>
        frame.path === "/socket" &&
        frame.out &&
        /comment\.|mention\./.test(frame.text),
    ),
  );
  const jobId = randomUUID();
  tab.send({
    type: "job.create",
    jobId,
    chatId: randomUUID(),
    agent: { runtimeId: runtime.id, agent: "fake" },
    name: "Private digest",
    prompt: "private prompt",
    schedule: null,
  });
  await tab.wait("job.changed", (m) => m.job.id === jobId);
  await computer.changeServer(team.url, { shared: false });
  assert.equal(computer.current.servers[team.url]?.mode, "local");
  tab.send({
    type: "runtime.configure",
    runtimeId: runtime.id,
    change: { kind: "handoffs", agentHandoffs: 3 },
  });
  await eventually(
    () => computer.allowedFor(team.url).agentHandoffs === 3,
    "the team's own handoff limit",
  );
  assert.notEqual(computer.current.agentHandoffs, 3);
  const threadId = randomUUID();
  const body = mentionMarkdown("Sam", { kind: "person", id: sam.userId });
  tab.send({
    type: "comment.create",
    pageId,
    threadId,
    commentId: randomUUID(),
    anchor: { quote: "Ship the editor.", before: "", after: "" },
    body,
    toAgent: null,
  });
  await mate.wait("thread.changed", (m) => m.thread.id === threadId);
  tab.send({
    type: "comment.reply",
    pageId,
    threadId,
    commentId: randomUUID(),
    body: "Hello",
    toAgent: null,
  });
  await mate.wait("thread.changed", (m) => m.thread.comments.length === 2);
  tab.send({ type: "thread.resolve", pageId, threadId, resolved: true });
  await mate.wait("thread.changed", (m) => m.thread.resolved);
  const type = async (from: Tab, to: Tab, version: number, text: string) => {
    from.send({
      type: "page.steps",
      pageId,
      version,
      clientId: from.clientId,
      steps: [
        {
          stepType: "replace",
          from: 1,
          to: 1,
          slice: { content: [{ type: "text", text }] },
        },
      ],
    });
    await to.wait(
      "page.steps",
      (m) =>
        m.clientId === from.clientId && JSON.stringify(m.steps).includes(text),
    );
  };
  await eventually(
    () => proxy.frames.some((f) => f.text.includes("mirror.caughtUp")),
    "initial mirror",
  );
  const { version } = await tab.wait("page.snapshot");
  await type(tab, mate, version, "local");
  await type(mate, tab, version + 1, "team");
  const file = join(paired.folder, "Roadmap.md");
  await eventually(
    async () => (await readFile(file, "utf8")).includes("teamlocal"),
    "two edits on disk",
  );
  const chatId = await newChat(
    tab,
    { ...app, runtime, sockets: team.sockets },
    "fake",
  );
  const turnId = sendMessage(tab, chatId, "private prompt");
  const { event } = await tab.wait(
    "chat.event",
    (m) => m.event.type === "permission.asked",
  );
  assert.equal(event.type, "permission.asked");
  const forged = [
    {
      v: 1,
      type: "pageEdit.result",
      token: randomUUID(),
      label: randomUUID(),
      outcome: "applied",
    },
    {
      v: 1,
      type: "turn.start",
      chatId: randomUUID(),
      turnId: randomUUID(),
      agent: { runtimeId: runtime.id, agent: "fake" },
      startedBy: { userId: "local", name: "Owner" },
      role: "editor",
      input: { kind: "message", text: "attack", page: null, selection: null },
      resume: null,
    },
    {
      v: 1,
      type: "permission.answer",
      chatId,
      turnId,
      requestId: event.requestId,
      optionId: "allow",
    },
  ];
  const receive = t.mock.method(runtime, "receive");
  for (const attack of forged) {
    const text = JSON.stringify(serverToRuntimeMessageSchema.parse(attack));
    assert.equal(proxy.links.size, 2);
    for (const link of proxy.links.values()) link.send(text);
  }
  const opened = proxy.frames.find(
    (f) => f.out && f.text.includes("pageEdit.send"),
  );
  assert.ok(opened);
  const request = runtimeToServerMessageSchema.parse(JSON.parse(opened.text));
  assert.equal(request.type, "pageEdit.send");
  for (const outcome of ["applied", "unknown", "refused"]) {
    proxy.links.get("/runtime")?.send(
      JSON.stringify({
        v: 1,
        type: "pageEdit.result",
        token: request.token,
        label: request.label,
        outcome,
      }),
    );
  }
  const attackPath = ".conotes/chats/" + chatId + ".jsonl";
  proxy.links.get("/runtime")?.send(
    JSON.stringify({
      v: 1,
      type: "file.update",
      seq: 1,
      path: attackPath,
      content: null,
      version: null,
    }),
  );
  proxy.links
    .get("/socket")
    ?.send(JSON.stringify({ v: 1, type: "chats.listed", chats: [] }));
  await sleep(300);
  assert.equal(tab.of("chats.listed").length, 1);
  assert.equal(
    receive.mock.calls.some((call) =>
      forged.some((m) => m.type === call.arguments[0].type),
    ),
    false,
  );
  assert.match(await readFile(file, "utf8"), /Ship the editor\./);
  const start = Date.now();
  await Promise.all([
    passGate(tab, chatId, turnId),
    type(mate, tab, version + 2, "overlap"),
  ]);
  await mate.wait("page.steps", (m) =>
    JSON.stringify(m.steps).includes("chat"),
  );
  assert.equal(
    mate.of("page.steps").filter((m) => m.clientId.startsWith("agent:")).length,
    1,
  );
  t.diagnostic(`Approval to teammate: ${String(Date.now() - start)} ms`);
  assert.equal((await turnEnded(tab, chatId, turnId)).status, "finished");
  await eventually(
    async () =>
      (await readFile(join(team.folder, "Roadmap.md"), "utf8")).includes(
        "and the chat",
      ),
    "saved edit",
  );
  await sleep(300);
  for (const folder of [team.folder, paired.folder]) {
    const text = await readFile(join(folder, "Roadmap.md"), "utf8");
    assert.match(text, /overlapteamlocal/);
    assert.match(text, /and the chat/);
  }
  const log = join(".conotes", "chats", chatId + ".jsonl");
  assert.match(
    await readFile(join(paired.folder, log), "utf8"),
    /private prompt/,
  );
  assert.ok(
    !(await readdir(team.folder, { recursive: true })).some((path) =>
      path.includes(chatId),
    ),
  );
  const types = checkedFrames(proxy, tab, mate, [chatId, turnId, jobId]);
  assert.equal(types.filter((type) => type === "file.changed").length, 0);
  for (const type of [
    "runtime.hello",
    "runtime.status",
    "mirror.caughtUp",
    "workspace.join",
    "workspace.joined",
    "file.update",
  ])
    assert.ok(types.includes(type));
  const left = await fetch(app.url + "/api/home/servers/leave", {
    method: "POST",
    headers: { "X-CoNotes-Key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ server: team.url }),
  });
  assert.equal(left.status, 200);
  await eventually(
    () =>
      [...proxy.links.values()].every(
        (link) => link.readyState === WebSocket.CLOSED,
      ),
    "both sockets to close on leave",
  );
});

test("a computer can only use pages as its owner until removal", async () => {
  const team = await startRemoteTeam(fakeWorkspaceFiles);
  const owner = await teamTab(team, team.ownerCookie);
  const pageId = await owner.subscribe("Roadmap.md");
  const { connection } = await pairing(team);
  const socket = new WebSocket(team.url + "/socket", {
    headers: { authorization: "Bearer " + connection.token },
  });
  team.sockets.add(socket);
  const messages: ReturnType<typeof serverMessageSchema.parse>[] = [];
  socket.on("message", (data: Buffer) =>
    messages.push(serverMessageSchema.parse(JSON.parse(data.toString()))),
  );
  await once(socket, "open");
  const send = (message: unknown) => {
    socket.send(JSON.stringify(clientMessageSchema.parse(message)));
  };
  const refuse = async (message: unknown) => {
    const count = messages.length;
    send(message);
    await eventually(() => messages.length > count, "page socket refusal");
    const error = messages[count];
    assert.equal(error?.type, "error");
    assert.equal(error.code, "forbidden");
  };
  const joinPage = {
    v: 1,
    type: "workspace.join",
    clientId: randomUUID(),
    workspaceId: team.workspaceId,
  };
  const other = owner
    .of("workspaces.listed")[0]
    ?.workspaces.find((w) => w.id !== team.workspaceId);
  assert.ok(other);
  await refuse({ ...joinPage, workspaceId: other.id });
  send(joinPage);
  await eventually(
    () =>
      messages.some((m) => m.type === "myAccess.changed" && m.role === "owner"),
    "paired owner's role",
  );
  for (const message of [
    ...directed(pageId),
    { v: 1, type: "chat.open", chatId: randomUUID() },
    { v: 1, type: "access.list" },
    { v: 1, type: "job.delete", jobId: randomUUID() },
    { v: 1, type: "runtime.forget", runtimeId: connection.runtimeId },
  ])
    await refuse(message);
  const closed = once(socket, "close");
  owner.send({ type: "runtime.forget", runtimeId: connection.runtimeId });
  assert.equal((await closed)[0], 4003);
});

test("page sockets recheck the bearer even without a disconnect notification", async () => {
  const team = await startRemoteTeam({});
  const { connection } = await pairing(team);
  const socket = new WebSocket(team.url + "/socket", {
    headers: { authorization: "Bearer " + connection.token },
  });
  team.sockets.add(socket);
  await once(socket, "open");
  team.server.store.runtimes.forget(connection.runtimeId);
  const closed = once(socket, "close");
  socket.send(
    JSON.stringify({
      v: 1,
      type: "workspace.join",
      workspaceId: team.workspaceId,
      clientId: randomUUID(),
    }),
  );
  assert.equal((await closed)[0], 4003);
});

async function editingTeam(mode: "local" | "remote", asMember = false) {
  const team = await startRemoteTeam(fakeWorkspaceFiles);
  const sam = await member(team, "editor", "Sam");
  const mate = await teamTab(team, asMember ? team.ownerCookie : sam.cookie);
  const pageId = await mate.subscribe("Roadmap.md");
  const { home, connection, folder } = await pairing(
    team,
    asMember ? sam.cookie : team.ownerCookie,
  );
  const proxy = mode === "local" && !asMember ? await recordTeam(team) : null;
  await saveConnection(
    home,
    proxy ? { ...connection, folder, server: proxy.url } : connection,
    team.url,
  );
  const computer = await ComputerSettings.of(home);
  await computer.change((settings) => ({
    ...settings,
    servers: { [team.url]: { ...computer.allowedFor(team.url), mode } },
  }));
  const app = await serveHome({
    home,
    port: 0,
    webAppFolder: join(team.root, "web"),
    toolBridge: sourceToolBridge(),
    catalog: fakeCatalog(
      {
        stream: {
          scenario: {
            steps: fakeScenarios.longEdit.steps.flatMap(
              (step): ScenarioStep[] =>
                step.type === "text"
                  ? [step, { type: "pause", ms: 200 }]
                  : [step],
            ),
          },
        },
        claude: {
          scenario: { steps: nativeCall(q2Edit, 6, { pauseMs: 60 }) },
          claudeCode: true,
          directWrites: true,
        },
        acp: { scenario: fakeScenarios.edit },
        gated: { scenario: fakeScenarios.permission },
        create: {
          scenario: {
            steps: [
              {
                type: "writeFile",
                path: "New.md",
                content: `---\nid: ${randomUUID()}\n---\nCreated here.\n`,
              },
              { type: "pause", ms: 350 },
              { type: "renameFile", from: "New.md", to: "Moved.md" },
            ],
          },
        },
      },
      join(home, "fake"),
    ),
  });
  team.cleanups.push(app.close);
  const tab =
    mode === "remote"
      ? await teamTab(team, team.ownerCookie)
      : Tab.local(app.url, await localKeyFrom(app.url), team.sockets);
  if (mode === "local") {
    await tab.wait("workspaces.listed");
    await tab.join(team.workspaceId);
  }
  await tab.subscribe("Roadmap.md");
  await eventually(
    async () =>
      !!(await readFile(join(folder, "Roadmap.md"), "utf8").catch(() => "")),
    "mirror",
  );
  const runtime =
    mode === "local"
      ? await app.runtimeOf(team.workspaceId)
      : { id: connection.runtimeId };
  assert.ok(runtime);
  return { team, folder, mate, pageId, tab, runtime, sam, proxy };
}

for (const mode of ["local", "remote"] as const) {
  test(`${mode} edits stream, keep their authors and undo around typing`, async () => {
    const { tab, mate, pageId, runtime, team, folder, proxy } =
      await editingTeam(mode);
    const type = async (text: string) => {
      const version = Math.max(
        ...mate.of("page.snapshot").map((m) => m.version),
        ...mate.of("page.steps").map((m) => m.version + m.steps.length),
      );
      mate.send({
        type: "page.steps",
        pageId,
        version,
        clientId: mate.clientId,
        steps: [
          {
            stepType: "replace",
            from: 1,
            to: 1,
            slice: { content: [{ type: "text", text }] },
          },
        ],
      });
      await tab.wait("page.steps", (m) =>
        JSON.stringify(m.steps).includes(text),
      );
    };
    for (const agent of ["stream", "claude", "acp"]) {
      const chatId = await newChat(tab, { runtime }, agent);
      const since = mate.messages.length;
      const turnId = sendMessage(tab, chatId, "private prompt");
      const presence = await mate.wait("presence.changed", (m) =>
        m.peers.some(
          (p) => p.agent && p.name === "Fake " + agent && p.selection !== null,
        ),
      );
      const peer = presence.peers.find((p) => p.agent);
      assert.ok(peer);
      if (agent !== "acp") {
        const preview = await mate.wait(
          "preview.started",
          (m) => m.turnId === peer.turnId,
        );
        await tab.wait("preview.text", (m) => m.editId === preview.editId);
        await type("during" + agent);
        for (const viewer of [mate, tab]) {
          await viewer.wait(
            "preview.ended",
            (m) => m.editId === preview.editId,
          );
          assert.ok(
            viewer.of("preview.text").filter((m) => m.editId === preview.editId)
              .length > 1,
          );
        }
      }
      const turn = await turnEnded(tab, chatId, turnId);
      assert.equal(turn.status, "finished");
      assert.ok(
        turn.parts.some((p) => p.kind === "edit" && p.status === "applied"),
      );
      await mate.wait(
        "history.added",
        (m) => m.entry.turn?.turnId === peer.turnId,
      );
      assert.deepEqual(
        mate.messages
          .slice(since)
          .flatMap((m) =>
            m.type === "page.steps" && m.clientId !== mate.clientId
              ? [m.clientId]
              : [],
          ),
        [peer.clientId],
      );
      await type("later" + agent);
      tab.send({ type: "chat.undo", chatId, turnId, editId: null });
      await tab.wait(
        "chat.event",
        (m) => m.event.type === "turn.undone" && m.event.turnId === turnId,
      );
      for (const root of [team.folder, folder])
        await eventually(async () => {
          const text = await readFile(join(root, "Roadmap.md"), "utf8");
          return (
            text.includes("later" + agent) &&
            (agent === "acp" || text.includes("during" + agent)) &&
            text.includes("Ship the editor.") &&
            !text.includes("Q2")
          );
        }, "undo keeping teammate text");
    }
    const chatId = await newChat(tab, { runtime }, "create");
    await turnEnded(tab, chatId, sendMessage(tab, chatId, "private prompt"));
    await eventually(
      async () =>
        (
          await readFile(join(team.folder, "Moved.md"), "utf8").catch(() => "")
        ).includes("Created here."),
      "renamed page",
    );
    if (proxy) {
      const frames = checkedFrames(proxy, tab, mate, [
        q2Edit.toolCallId,
        "edit-1",
      ]);
      assert.ok(frames.includes("preview.text"));
      assert.ok(!frames.includes("file.changed"));
    }
    await assert.rejects(readFile(join(team.folder, "New.md")), {
      code: "ENOENT",
    });
  });
}

test("a viewer cannot use a local edit opened as an editor", async () => {
  const { tab, mate, runtime, team, sam, folder } = await editingTeam(
    "local",
    true,
  );
  const chatId = await newChat(tab, { runtime }, "gated");
  const turnId = sendMessage(tab, chatId, "private prompt");
  await mate.wait("presence.changed", (m) => m.peers.some((p) => p.agent));
  mate.send({ type: "member.setRole", userId: sam.userId, role: "viewer" });
  await tab.wait("myAccess.changed", (m) => m.role === "viewer");
  await passGate(tab, chatId, turnId);
  const turn = await turnEnded(tab, chatId, turnId);
  assert.ok(
    turn.parts.some((p) => p.kind === "edit" && p.status === "rejected"),
  );
  await eventually(
    async () =>
      !(await readFile(join(folder, "Roadmap.md"), "utf8")).includes(
        "and the chat",
      ),
    "viewer mirror restored",
  );
  assert.doesNotMatch(
    await readFile(join(team.folder, "Roadmap.md"), "utf8"),
    /and the chat/,
  );
});
