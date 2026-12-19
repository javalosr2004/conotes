import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after } from "node:test";
import { sessionSchema } from "@conotes/protocol";
import type {
  JoinedServerSettings,
  Role,
  RuntimeSummary,
} from "@conotes/protocol";
import {
  ComputerSettings,
  fakeCatalog,
  serverOrigin,
  sourceToolBridge,
} from "@conotes/runtime";
import type { FakeAgent, PlacesStore } from "@conotes/runtime";
import type { RunningTeamServer } from "@conotes/server";
import { WebSocket, WebSocketServer } from "ws";
import { connect } from "../connect";
import type { ConnectedRuntime } from "../connect";
import { serveTeam } from "../serve";
import { Tab } from "./agentTabs";

export interface Reply {
  status: number;
  body: Record<string, unknown>;
  cookie: string | null;
}

export interface RemoteTeam {
  url: string;
  root: string;
  server: RunningTeamServer;
  clock: { time: number };
  ownerCookie: string;
  workspaceId: string;
  folder: string;
  sockets: Set<WebSocket>;
  cleanups: (() => Promise<void>)[];
  call: (
    path: string,
    body?: unknown,
    cookie?: string | null,
  ) => Promise<Reply>;
}

export interface Computer extends ConnectedRuntime {
  home: string;
  mirrorRoot: string;
}

function objectOf(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? Object.fromEntries(Object.entries(value))
    : {};
}

export async function eventually(
  check: () => Promise<boolean> | boolean,
  what: string,
  timeoutMs = 10_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

export async function writeFiles(
  folder: string,
  files: Record<string, string | Buffer>,
): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(folder, path)), { recursive: true });
    await writeFile(join(folder, path), content);
  }
}

export async function startRemoteTeam(
  files: Record<string, string | Buffer>,
): Promise<RemoteTeam> {
  const root = await mkdtemp(join(tmpdir(), "conotes-remote-"));
  const web = join(root, "web");
  await mkdir(web);
  await writeFile(join(web, "index.html"), "<!doctype html>");
  const clock = { time: Date.now() };
  const server = await serveTeam({
    dataFolder: join(root, "data"),
    webAppFolder: web,
    host: "127.0.0.1",
    port: 0,
    setupCode: "remote-runtime-setup",
    now: () => clock.time,
    hostOptions: { saveDelayMs: 20, snapshotDelayMs: 600_000 },
  });
  const sockets = new Set<WebSocket>();
  const cleanups: (() => Promise<void>)[] = [];
  after(async () => {
    for (const cleanup of cleanups.reverse()) await cleanup();
    for (const socket of sockets) socket.terminate();
    await server.close();
    await rm(root, { recursive: true, force: true });
  });
  const call = async (
    path: string,
    body?: unknown,
    cookie: string | null = null,
  ): Promise<Reply> => {
    const response = await fetch(`${server.url}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(cookie === null ? {} : { Cookie: cookie }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: text === "" ? {} : objectOf(JSON.parse(text)),
      cookie: response.headers.get("set-cookie")?.split(";")[0] ?? null,
    };
  };
  const setup = await call("/api/setup", {
    name: "Ana",
    email: "ana@example.com",
    password: "correct horse battery",
    code: "remote-runtime-setup",
  });
  const ownerCookie = setup.cookie ?? "";
  const created = await call(
    "/api/workspaces",
    { name: "Team notes" },
    ownerCookie,
  );
  const workspaceId = String(created.body.workspaceId);
  const folder = join(root, "data", "workspaces", workspaceId);
  await writeFiles(folder, files);
  return {
    url: server.url,
    root,
    server,
    clock,
    ownerCookie,
    workspaceId,
    folder,
    sockets,
    cleanups,
    call,
  };
}

export async function teamTab(team: RemoteTeam, cookie: string): Promise<Tab> {
  const tab = Tab.connect(team.url, cookie, team.sockets);
  await tab.wait("workspaces.listed");
  await tab.join(team.workspaceId);
  return tab;
}

export function runtimeSeen(
  tab: Tab,
  runtimeId: string,
): RuntimeSummary | null {
  let seen: RuntimeSummary | null = null;
  for (const message of tab.messages) {
    if (message.type === "runtimes.listed") {
      seen =
        message.runtimes.find((runtime) => runtime.id === runtimeId) ?? null;
    } else if (
      message.type === "runtime.changed" &&
      message.runtime.id === runtimeId
    ) {
      seen = message.runtime;
    }
  }
  return seen;
}

export async function member(
  team: RemoteTeam,
  role: Role,
  name: string,
): Promise<{ cookie: string; userId: string }> {
  const owner = await teamTab(team, team.ownerCookie);
  owner.send({ type: "invitation.create", role, email: null });
  const { token } = await owner.wait("invitation.created");
  const reply = await team.call("/api/invitations/accept", {
    token,
    account: {
      name,
      email: `${name.toLowerCase()}@example.com`,
      password: "a long password",
    },
  });
  const session = sessionSchema.parse(
    (await team.call("/api/session", undefined, reply.cookie)).body,
  );
  if (session.kind !== "user") throw new Error("The invitation failed");
  return { cookie: reply.cookie ?? "", userId: session.user.id };
}

export async function approve(
  team: RemoteTeam,
  cookie: string,
  prompt: { code: string },
): Promise<Reply> {
  return team.call(
    "/api/pairing/approve",
    { code: prompt.code, workspaceIds: [team.workspaceId] },
    cookie,
  );
}

export async function pairComputer(
  team: RemoteTeam,
  options: {
    cookie?: string;
    agents?: Record<string, FakeAgent>;
    home?: string;
    folder?: string;
    places?: PlacesStore;
  } = {},
): Promise<Computer> {
  const home = options.home ?? (await mkdtemp(join(team.root, "home-")));
  const mirrorRoot = join(home, "CoNotes");
  const connected = await connect({
    server: team.url,
    home,
    mirrorRoot,
    toolBridge: sourceToolBridge(),
    catalog: fakeCatalog(options.agents ?? {}, join(home, "agent-state")),
    pollMs: 20,
    settleMs: 30,
    ...(options.places === undefined ? {} : { places: options.places }),
    ...(options.folder === undefined ? {} : { folder: options.folder }),
    showPairing: (prompt) => {
      void approve(team, options.cookie ?? team.ownerCookie, prompt);
    },
  });
  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    await connected.close();
  };
  team.cleanups.push(close);
  await connected.mirror.ready();
  return { ...connected, close, home, mirrorRoot };
}

export async function allowOnComputer(
  computer: Computer,
  allowed: Partial<JoinedServerSettings>,
): Promise<void> {
  const settings = await ComputerSettings.of(computer.home);
  const server = serverOrigin(computer.connection.server);
  await settings.change((current) => ({
    ...current,
    servers: {
      ...current.servers,
      [server]: { ...settings.allowedFor(server), ...allowed },
    },
  }));
}

export interface Recording {
  drop?: (text: string) => boolean;
  halfOpen?: boolean;
  frames: { path: string; out: boolean; text: string }[];
  links: Map<string, WebSocket>;
  url: string;
}

export async function recordTeam(team: RemoteTeam): Promise<Recording> {
  const proxy = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  const frames: Recording["frames"] = [];
  const links = new Map<string, WebSocket>();
  const recording: Recording = { frames, links, url: "" };
  proxy.on("connection", (client, req) => {
    const path = req.url ?? "";
    links.set(path, client);
    const upstream = new WebSocket(team.url + path, {
      headers: {
        authorization: req.headers.authorization ?? "",
        "x-conotes-mirror-only": req.headers["x-conotes-mirror-only"] ?? "",
      },
    });
    team.sockets.add(upstream);
    const pending: string[] = [];
    upstream.on("open", () => {
      for (const text of pending) upstream.send(text);
    });
    client.on("message", (data: Buffer) => {
      const text = data.toString();
      frames.push({ path, out: true, text });
      if (upstream.readyState === WebSocket.OPEN) upstream.send(text);
      else pending.push(text);
    });
    upstream.on("message", (data: Buffer) => {
      const text = data.toString();
      frames.push({ path, out: false, text });
      if (path === "/runtime" && recording.drop?.(text)) {
        client.terminate();
        return;
      }
      client.send(text);
    });
    client.on("close", () => {
      if (!recording.halfOpen) upstream.close();
    });
    upstream.on("close", () => {
      client.close();
    });
  });
  await once(proxy, "listening");
  team.cleanups.push(() => {
    for (const client of proxy.clients) client.terminate();
    proxy.close();
    return Promise.resolve();
  });
  const address = proxy.address();
  assert.ok(typeof address === "object" && address);
  recording.url = `http://127.0.0.1:${String(address.port)}`;
  return recording;
}
