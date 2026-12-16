import { readFile } from "node:fs/promises";
import type { z } from "zod";
import type { Page, WebSocketRoute } from "@playwright/test";
import { clientMessageSchema, protocolVersion } from "@conotes/protocol";
import type { ServerMessage, TreeEntry } from "@conotes/protocol";
import {
  childFolder,
  docText,
  emptyDoc,
  fakeTimes,
  folderOf,
  freePath,
  loadWorkspace,
  placeInOrder,
  relocate,
  sortedChildren,
  stableId,
  subtree,
} from "./fakeWorkspace";
import type { FakeWorkspace } from "./fakeWorkspace";
import { isLocalClientMessage } from "./localProtocol";
import type {
  FindResult,
  LocalClientMessage,
  LocalServerMessage,
} from "./localProtocol";

type WithoutVersion<Message> = Message extends unknown
  ? Omit<Message, "v">
  : never;
type Outgoing = WithoutVersion<ServerMessage | LocalServerMessage>;
type ClientMessage = z.infer<typeof clientMessageSchema> | LocalClientMessage;

function parseClientMessage(data: string): ClientMessage | null {
  const value: unknown = JSON.parse(data);
  if (isLocalClientMessage(value)) return value;
  const parsed = clientMessageSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export interface FakeServer {
  workspace: FakeWorkspace;
  received: ClientMessage[];
  problems: string[];
  disconnect: () => Promise<void>;
}

function excerptFor(
  text: string,
  query: string,
): Pick<FindResult, "excerpt" | "matches"> {
  const lower = text.toLowerCase();
  const at = lower.indexOf(query);
  const start = Math.max(0, at - 30);
  const excerpt = (start > 0 ? "…" : "") + text.slice(start, start + 120);
  const matches: [number, number][] = [];
  const lowerExcerpt = excerpt.toLowerCase();
  for (
    let index = lowerExcerpt.indexOf(query);
    index !== -1;
    index = lowerExcerpt.indexOf(query, index + 1)
  ) {
    matches.push([index, index + query.length]);
  }
  return { excerpt, matches };
}

function find(workspace: FakeWorkspace, text: string): FindResult[] {
  const query = text.toLowerCase();
  return [...workspace.entries.values()].flatMap((entry) => {
    const page = entry.id === null ? undefined : workspace.pages.get(entry.id);
    const body = page === undefined ? "" : docText(page.doc).trim();
    const inTitle = entry.title.toLowerCase().includes(query);
    if (!inTitle && !body.toLowerCase().includes(query)) return [];
    const { excerpt, matches } = body.toLowerCase().includes(query)
      ? excerptFor(body, query)
      : { excerpt: body.slice(0, 120), matches: [] };
    return [
      {
        path: entry.path,
        pageId: entry.id,
        title: entry.title,
        excerpt,
        matches,
      },
    ];
  });
}

class Connection {
  constructor(
    private readonly socket: WebSocketRoute,
    private readonly server: FakeServer,
  ) {}

  private get workspace(): FakeWorkspace {
    return this.server.workspace;
  }

  send(message: Outgoing): void {
    this.socket.send(JSON.stringify({ v: protocolVersion, ...message }));
  }

  private treeChanged(removed: string[], upserted: TreeEntry[]): void {
    const upsertedPaths = new Set(upserted.map((entry) => entry.path));
    this.send({
      type: "tree.changed",
      seq: 2,
      changes: [
        ...removed
          .filter((path) => !upsertedPaths.has(path))
          .map((path) => ({ kind: "removed" as const, path })),
        ...upserted.map((entry) => ({ kind: "upserted" as const, entry })),
      ],
    });
    this.send({ type: "order.changed", order: this.workspace.order });
  }

  private snapshot(pageId: string): void {
    const page = this.workspace.pages.get(pageId);
    if (page === undefined) {
      this.send({ type: "error", code: "not-found", message: "No such page" });
      return;
    }
    this.send({
      type: "page.snapshot",
      pageId,
      version: page.version,
      doc: page.doc,
    });
  }

  handle(message: ClientMessage): void {
    const workspace = this.workspace;
    switch (message.type) {
      case "workspace.join":
        this.send({ type: "order.changed", order: workspace.order });
        this.send({ type: "favorites.changed", pageIds: workspace.favorites });
        this.send({
          type: "workspace.joined",
          workspaceId: workspace.id,
          name: workspace.name,
          seq: 1,
          tree: [...workspace.entries.values()],
        });
        return;
      case "page.subscribe":
        this.snapshot(message.pageId);
        return;
      case "page.steps": {
        const page = workspace.pages.get(message.pageId);
        if (page === undefined) return;
        page.version += message.steps.length;
        this.send({ ...message, version: page.version - message.steps.length });
        return;
      }
      case "page.create": {
        const parent =
          message.parentPath === null
            ? null
            : workspace.entries.get(message.parentPath);
        const folder =
          parent === null
            ? ""
            : parent === undefined
              ? null
              : childFolder(parent);
        if (folder === null) return;
        const path = freePath(workspace, folder, message.title);
        const entry: TreeEntry = {
          path,
          id: message.id,
          title: path.slice(folder === "" ? 0 : folder.length + 1, -3),
          kind: "page",
        };
        workspace.entries.set(path, entry);
        workspace.pages.set(message.id, {
          doc: emptyDoc(),
          version: 0,
          history: [],
        });
        placeInOrder(workspace, path, Number.MAX_SAFE_INTEGER);
        this.treeChanged([], [entry]);
        return;
      }
      case "page.identify": {
        const entry = workspace.entries.get(message.path);
        if (entry?.id !== null) return;
        const identified = { ...entry, id: stableId(entry.path) };
        workspace.entries.set(entry.path, identified);
        workspace.pages.set(identified.id, {
          doc: emptyDoc(),
          version: 0,
          history: [],
        });
        this.treeChanged([], [identified]);
        return;
      }
      case "page.rename": {
        const entry = workspace.entries.get(message.path);
        if (entry === undefined) return;
        const at = sortedChildren(workspace, folderOf(entry.path)).findIndex(
          (other) => other.path === entry.path,
        );
        const path = freePath(workspace, folderOf(entry.path), message.title);
        const change = relocate(workspace, entry, path, message.title);
        placeInOrder(workspace, path, at);
        this.treeChanged(change.removed, change.upserted);
        return;
      }
      case "page.move": {
        const entry = workspace.entries.get(message.path);
        const parent =
          message.parentPath === null
            ? null
            : workspace.entries.get(message.parentPath);
        if (entry === undefined || parent === undefined) return;
        const folder = parent === null ? "" : childFolder(parent);
        if (folder === null) return;
        const name = entry.path
          .slice(folderOf(entry.path).length)
          .replace(/^\//, "");
        const path =
          folderOf(entry.path) === folder
            ? entry.path
            : folder === ""
              ? name
              : `${folder}/${name}`;
        const change =
          path === entry.path
            ? { removed: [], upserted: [entry] }
            : relocate(workspace, entry, path, entry.title);
        placeInOrder(workspace, path, message.index);
        this.treeChanged(change.removed, change.upserted);
        return;
      }
      case "page.trash": {
        const entry = workspace.entries.get(message.path);
        if (entry === undefined) return;
        const entries = subtree(workspace, entry);
        for (const other of entries) workspace.entries.delete(other.path);
        workspace.trash.push({
          item: {
            trashId: stableId(`trash:${entry.path}`),
            path: entry.path,
            title: entry.title,
            kind: entry.kind,
            trashedAt: fakeTimes.now,
          },
          entries,
        });
        this.treeChanged(
          entries.map((other) => other.path),
          [],
        );
        return;
      }
      case "trash.list":
        this.send({
          type: "trash.listed",
          items: workspace.trash.map((trashed) => trashed.item),
        });
        return;
      case "trash.restore": {
        const at = workspace.trash.findIndex(
          (trashed) => trashed.item.trashId === message.trashId,
        );
        const [trashed] = workspace.trash.splice(at, at === -1 ? 0 : 1);
        if (trashed === undefined) return;
        for (const entry of trashed.entries)
          workspace.entries.set(entry.path, entry);
        this.treeChanged([], trashed.entries);
        return;
      }
      case "favorite.set": {
        const id = workspace.entries.get(message.path)?.id ?? null;
        if (id === null) return;
        workspace.favorites = workspace.favorites.filter(
          (other) => other !== id,
        );
        if (message.favorite) workspace.favorites.push(id);
        this.send({ type: "favorites.changed", pageIds: workspace.favorites });
        return;
      }
      case "find.query":
        this.send({
          type: "find.results",
          requestId: message.requestId,
          results: find(workspace, message.text),
        });
        return;
      case "history.list": {
        const page = workspace.pages.get(message.pageId);
        this.send({
          type: "history.listed",
          pageId: message.pageId,
          entries: page?.history.map((version) => version.entry) ?? [],
        });
        return;
      }
      case "history.preview": {
        const version = workspace.pages
          .get(message.pageId)
          ?.history.find((item) => item.entry.id === message.versionId);
        if (version !== undefined) {
          this.send({
            type: "history.previewed",
            pageId: message.pageId,
            versionId: message.versionId,
            doc: version.doc,
          });
        }
        return;
      }
      case "history.restore": {
        const page = workspace.pages.get(message.pageId);
        const version = page?.history.find(
          (item) => item.entry.id === message.versionId,
        );
        if (page === undefined || version === undefined) return;
        const saved = {
          entry: {
            id: `v${page.history.length + 1}`,
            at: fakeTimes.now,
            by: "you",
            kind: "snapshot" as const,
          },
          doc: page.doc,
        };
        page.history.unshift(saved);
        page.doc = version.doc;
        page.version += 1;
        this.send({
          type: "history.added",
          pageId: message.pageId,
          entry: saved.entry,
        });
        this.snapshot(message.pageId);
        return;
      }
      case "page.unsubscribe":
      case "presence.update":
      case "chat.send":
      case "permission.answer":
      case "question.answer":
        return;
    }
  }
}

export async function startFakeServer(
  page: Page,
  fixtureFolder: string,
  name = "Notebook",
): Promise<FakeServer> {
  const sockets: WebSocketRoute[] = [];
  const server: FakeServer = {
    workspace: loadWorkspace(fixtureFolder, name),
    received: [],
    problems: [],
    disconnect: async () => {
      await Promise.all(sockets.splice(0).map((socket) => socket.close()));
    },
  };
  await page.routeWebSocket(/\/socket$/, (socket) => {
    sockets.push(socket);
    const connection = new Connection(socket, server);
    socket.onMessage((data) => {
      const message = parseClientMessage(String(data));
      if (message === null) {
        server.problems.push(`bad message: ${String(data)}`);
        return;
      }
      server.received.push(message);
      connection.handle(message);
    });
    connection.send({
      type: "workspaces.listed",
      workspaces: [{ id: server.workspace.id, name: server.workspace.name }],
    });
  });
  await page.route(/\/files\//, async (route) => {
    const path = decodeURIComponent(
      new URL(route.request().url()).pathname.replace(/^\/files\//, ""),
    );
    const source = server.workspace.sources.get(path);
    if (source === undefined) {
      await route.fulfill({ status: 404, body: "Not found" });
      return;
    }
    const type = path.endsWith(".svg")
      ? "image/svg+xml"
      : path.endsWith(".md")
        ? "text/markdown"
        : "text/plain";
    await route.fulfill({
      status: 200,
      body: await readFile(source),
      contentType: type,
    });
  });
  return server;
}
