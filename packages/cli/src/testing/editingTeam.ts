import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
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
import { serveHome } from "../serve";
import type { LocalApp } from "../home/localApp";
import { Tab } from "./agentTabs";
import { localKeyFrom } from "./localKey";
import {
  eventually,
  member,
  approve,
  recordTeam,
  startRemoteTeam,
  teamTab,
} from "./remoteTeam";
import type { Connection } from "@conotes/protocol";
import type { RemoteTeam, Recording } from "./remoteTeam";

async function pairing(
  team: RemoteTeam,
  cookie = team.ownerCookie,
): Promise<{ home: string; connection: Connection; folder: string }> {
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

export function checkedFrames(
  proxy: Awaited<ReturnType<typeof recordTeam>>,
  tab: Tab,
  mate: Tab,
  extra: string[],
): string[] {
  const privateData = new RegExp(
    [
      ...extra,
      ...tab.of("chat.changed").map((m) => m.chat.id),
      ...tab.of("job.changed").map((m) => m.job.id),
      ...tab
        .of("thread.changed")
        .flatMap((m) =>
          m.thread.comments.flatMap((c) =>
            c.sentTo ? [c.sentTo.chatId, c.sentTo.turnId] : [],
          ),
        ),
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
              "page.setIcon",
              "seen.mark",
              "page.subscribe",
              "page.steps",
              "comment.create",
              "comment.reply",
              "thread.resolve",
            ]
          : [
              "inbox.changed",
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
async function editingTeam(
  mode: "local" | "remote",
  asMember = false,
): Promise<{
  team: RemoteTeam;
  tab: Tab;
  mate: Tab;
  pageId: string;
  folder: string;
  runtime: { id: string };
  sam: Awaited<ReturnType<typeof member>>;
  proxy: Recording | null;
  app: LocalApp;
}> {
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
        photo: {
          directWrites: true,
          scenario: {
            steps: [
              {
                type: "writeFile",
                path: "image.png",
                content: "PNG\u0000bytes",
              },
            ],
          },
        },
        tools: {
          scenario: {
            steps: [
              {
                type: "callTool",
                toolCallId: "list-secret",
                server: "conotes",
                tool: "comment",
                input: { action: "list", path: "Roadmap.md" },
              },
              {
                type: "callTool",
                toolCallId: "resolve-secret",
                server: "conotes",
                tool: "comment",
                input: { action: "resolve", threadId: "{thread}" },
              },
              {
                type: "callTool",
                toolCallId: "plugin-secret",
                server: "conotes",
                tool: "list_plugins",
                input: {},
              },
              {
                type: "callTool",
                toolCallId: "jobs-secret",
                server: "conotes",
                tool: "create_job",
                input: {
                  name: "Hidden digest",
                  instructions: "private prompt",
                },
              },
              { type: "writeFile", path: "Photo.svg", content: "<svg></svg>" },
              { type: "writeFile", path: "Table.csv", content: "one,two" },
            ],
          },
        },
        pages: {
          scenario: {
            steps: [
              { type: "writeFile", path: "Draft.md", content: "Draft text\n" },
              {
                type: "callTool",
                toolCallId: "move",
                server: "conotes",
                tool: "move_page",
                input: { path: "Draft.md", title: "Final" },
              },
              { type: "writeFile", path: "Table.csv", content: "one,two" },
              {
                type: "callTool",
                toolCallId: "add",
                server: "conotes",
                tool: "add_file",
                input: { from: "Table.csv", page: "Final.md", name: "a.bin" },
              },
              {
                type: "callTool",
                toolCallId: "trash",
                server: "conotes",
                tool: "trash_page",
                input: { path: "Roadmap.md" },
              },
            ],
          },
        },
        reconnect: {
          scenario: {
            steps: [
              {
                type: "editFile",
                path: "Roadmap.md",
                oldText: "Ship the editor.",
                newText: "Before disconnect.",
              },
              { type: "pause", ms: 240 },
              {
                type: "editFile",
                path: "Roadmap.md",
                oldText: "Before disconnect.",
                newText: "After reconnect.",
              },
            ],
          },
        },
        handoff: {
          scenario: {
            steps: [
              {
                type: "callTool",
                toolCallId: "open-secret",
                server: "conotes",
                tool: "comment",
                input: {
                  action: "open",
                  path: "Roadmap.md",
                  find: "Ship the editor.",
                  body:
                    "[@Notes](mention:agent/notes) [@Sam](mention:person/" +
                    sam.userId +
                    ")",
                },
              },
              {
                type: "editFile",
                path: "Roadmap.md",
                oldText: "Ship the editor.",
                newText:
                  "Ship the editor. [@Notes](mention:agent/notes) [@Sam](mention:person/" +
                  sam.userId +
                  ")",
              },
            ],
          },
        },
        notes: {
          scenario: {
            steps: [
              {
                type: "callTool",
                toolCallId: "reply-secret",
                server: "conotes",
                tool: "comment",
                input: {
                  action: "reply",
                  threadId: "{thread}",
                  body: "I replied",
                },
              },
            ],
          },
        },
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
        answer: { scenario: fakeScenarios.reply },
        gated: { scenario: fakeScenarios.permission },
        locked: {
          scenario: fakeScenarios.reply,
          signIn: {
            key: "sk-fake-both-sides",
            code: "WDJB-MJHT",
            terminalFile: join(home, "signed-in"),
          },
        },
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
  return { team, folder, mate, pageId, tab, runtime, sam, proxy, app };
}

export { pairing, editingTeam };
