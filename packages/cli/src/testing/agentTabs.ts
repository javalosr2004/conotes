import { randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after } from "node:test";
import { foldChat, reduceChat } from "@conotes/core";
import type { ChatState, TurnState } from "@conotes/core";
import { serverMessageSchema } from "@conotes/protocol";
import type { ClientMessage, ServerMessage } from "@conotes/protocol";
import {
  fakeCatalog,
  fakeWorkspaceFiles,
  sourceToolBridge,
} from "@conotes/runtime";
import type { FakeAgent, Runtime, ScenarioStep } from "@conotes/runtime";
import type { RunningServer } from "@conotes/server";
import { WebSocket } from "ws";
import { serve } from "../serve";
import { localKeyFrom } from "./localKey";

type Of<T extends ServerMessage["type"]> = Extract<ServerMessage, { type: T }>;
type Outgoing = ClientMessage extends infer M
  ? M extends ClientMessage
    ? Omit<M, "v">
    : never
  : never;

export type Served = RunningServer & {
  runtime: Runtime;
  sockets: Set<WebSocket>;
};

export interface Place {
  root: string;
  folder: string;
  home: string;
  web: string;
  state: string;
  cleanups: (() => Promise<void> | void)[];
}

export async function makePlace(
  files: Record<string, string> = fakeWorkspaceFiles,
): Promise<Place> {
  const root = await mkdtemp(join(tmpdir(), "conotes-agents-"));
  const place: Place = {
    root,
    folder: join(root, "Notes"),
    home: join(root, "home"),
    web: join(root, "web"),
    state: join(root, "state"),
    cleanups: [],
  };
  after(async () => {
    for (const cleanup of place.cleanups.reverse()) await cleanup();
    await rm(root, { recursive: true, force: true });
  });
  for (const folder of [place.folder, place.home, place.web, place.state]) {
    await mkdir(folder, { recursive: true });
  }
  await writeFile(join(place.web, "index.html"), "<!doctype html>");
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(place.folder, path)), { recursive: true });
    await writeFile(join(place.folder, path), text);
  }
  return place;
}

export async function copyAsCrashed(place: Place): Promise<Place> {
  const folder = join(place.root, `Crashed-${randomUUID()}`);
  await cp(place.folder, folder, { recursive: true });
  await rm(join(folder, ".conotes", "lock"), { force: true });
  const home = join(place.root, `Home-${randomUUID()}`);
  await cp(place.home, home, { recursive: true });
  await rm(join(home, ".conotes", "workspaces.json"), { force: true });
  return { ...place, folder, home };
}

export async function serveAgents(
  place: Place,
  agents: Record<string, FakeAgent>,
  saveDelayMs = 20,
): Promise<Served> {
  const served = await serve({
    folder: place.folder,
    port: 0,
    webAppFolder: place.web,
    home: place.home,
    toolBridge: sourceToolBridge(),
    catalog: fakeCatalog(agents, place.state),
    hostOptions: { saveDelayMs, saveMaxWaitMs: saveDelayMs * 5 },
  });
  const sockets = new Set<WebSocket>();
  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    for (const socket of sockets) socket.terminate();
    await served.close();
  };
  place.cleanups.push(close);
  return { ...served, sockets, close };
}

export class Tab {
  readonly messages: ServerMessage[] = [];
  readonly clientId = randomUUID();
  workspaceId = "";
  private readonly waiters = new Set<() => void>();

  private constructor(private readonly socket: WebSocket) {
    socket.on("message", (data) => {
      if (!Buffer.isBuffer(data)) return;
      this.messages.push(
        serverMessageSchema.parse(JSON.parse(data.toString())),
      );
      for (const waiter of this.waiters) waiter();
    });
  }

  static async open(server: Served): Promise<Tab> {
    const key = await localKeyFrom(server.url);
    const tab = Tab.local(server.url, key, server.sockets);
    const listed = await tab.wait("workspaces.listed");
    await tab.join(listed.workspaces[0]?.id ?? "");
    return tab;
  }

  static connect(url: string, cookie: string, sockets: Set<WebSocket>): Tab {
    const socket = new WebSocket(`${url.replace("http", "ws")}/socket`, {
      headers: { Cookie: cookie },
    });
    sockets.add(socket);
    return new Tab(socket);
  }

  static local(url: string, key: string, sockets: Set<WebSocket>): Tab {
    const socket = new WebSocket(`${url.replace("http", "ws")}/socket`);
    socket.once("open", () => {
      socket.send(JSON.stringify({ v: 1, type: "local.key", key }));
    });
    sockets.add(socket);
    return new Tab(socket);
  }

  async join(workspaceId: string): Promise<void> {
    this.workspaceId = workspaceId;
    this.send({ type: "workspace.join", workspaceId, clientId: this.clientId });
    await this.wait("chats.listed");
  }

  send(message: Outgoing): void {
    this.socket.send(JSON.stringify({ v: 1, ...message }));
  }

  pageId(path: string): string {
    const joined = this.messages.find(
      (message): message is Of<"workspace.joined"> =>
        message.type === "workspace.joined",
    );
    const id = joined?.tree.find((entry) => entry.path === path)?.id;
    if (id == null) throw new Error(`No page at ${path}`);
    return id;
  }

  async subscribe(path: string): Promise<string> {
    const pageId = this.pageId(path);
    this.send({ type: "page.subscribe", pageId });
    await this.wait("threads.listed", (message) => message.pageId === pageId);
    return pageId;
  }

  async wait<T extends ServerMessage["type"]>(
    type: T,
    match: (message: Of<T>) => boolean = () => true,
  ): Promise<Of<T>> {
    const isType = (message: ServerMessage): message is Of<T> =>
      message.type === type;
    return this.until(
      () =>
        this.messages.find(
          (message): message is Of<T> => isType(message) && match(message),
        ) ?? null,
      type,
    );
  }

  until<T>(
    check: () => T | null,
    what: string,
    timeoutMs = 15_000,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const attempt = (): void => {
        const found = check();
        if (found === null) return;
        clearTimeout(timer);
        this.waiters.delete(attempt);
        resolve(found);
      };
      const timer = setTimeout(() => {
        this.waiters.delete(attempt);
        reject(new Error(`Timed out waiting for ${what}`));
      }, timeoutMs);
      this.waiters.add(attempt);
      attempt();
    });
  }

  of<T extends ServerMessage["type"]>(type: T): Of<T>[] {
    return this.messages.filter(
      (message): message is Of<T> => message.type === type,
    );
  }

  chat(chatId: string): ChatState {
    const opened = this.of("chat.opened").findLast(
      (message) => message.chatId === chatId,
    );
    const start = opened === undefined ? 0 : this.messages.indexOf(opened);
    return this.messages
      .slice(start + 1)
      .reduce(
        (state, message) =>
          message.type === "chat.event" && message.chatId === chatId
            ? reduceChat(state, message.event)
            : state,
        foldChat(chatId, opened?.events ?? []),
      );
  }
}

export const gate = (toolCallId: string): ScenarioStep => ({
  type: "permission",
  toolCallId,
  title: "Gate",
});

export async function newChat(
  tab: Tab,
  server: Served | { runtime: { id: string } },
  agent: string,
): Promise<string> {
  const chatId = randomUUID();
  tab.send({
    type: "chat.create",
    chatId,
    agent: { runtimeId: server.runtime.id, agent },
  });
  await tab.wait("chat.changed", (message) => message.chat.id === chatId);
  tab.send({ type: "chat.open", chatId });
  await tab.wait("chat.opened", (message) => message.chatId === chatId);
  return chatId;
}

export function sendMessage(tab: Tab, chatId: string, text = "Go"): string {
  const turnId = randomUUID();
  tab.send({ type: "chat.send", chatId, turnId, text, context: null });
  return turnId;
}

export async function passGate(
  tab: Tab,
  chatId: string,
  turnId: string,
  count = 1,
): Promise<void> {
  const requestId = await tab.until(() => {
    const turn = tab.chat(chatId).turns.find((item) => item.turnId === turnId);
    const asked = (turn?.parts ?? []).flatMap((part) =>
      part.kind === "permission" ? [part.requestId] : [],
    );
    return asked[count - 1] ?? null;
  }, "a permission");
  tab.send({
    type: "permission.answer",
    chatId,
    turnId,
    requestId,
    optionId: "allow",
  });
}

export function turnOf(tab: Tab, chatId: string, turnId: string): TurnState {
  const turn = tab.chat(chatId).turns.find((item) => item.turnId === turnId);
  if (turn === undefined) throw new Error("No such turn");
  return turn;
}

export function turnReaches(
  tab: Tab,
  chatId: string,
  turnId: string,
  statuses: readonly TurnState["status"][],
): Promise<TurnState> {
  return tab.until(
    () => {
      const turn = tab
        .chat(chatId)
        .turns.find((item) => item.turnId === turnId);
      return turn !== undefined && statuses.includes(turn.status) ? turn : null;
    },
    `turn ${statuses.join(" or ")}`,
  );
}

export function turnEnded(
  tab: Tab,
  chatId: string,
  turnId: string,
): Promise<TurnState> {
  return turnReaches(tab, chatId, turnId, ["finished", "failed", "cancelled"]);
}
