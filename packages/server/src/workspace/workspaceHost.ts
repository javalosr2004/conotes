import { readdir } from "node:fs/promises";
import { readPage } from "@conotes/core";
import type {
  ClientMessage,
  RuntimeToServerMessage,
  ServerMessage,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import type { Node } from "prosemirror-model";
import { PageHistory } from "../history/pageHistory";
import { hrefTargets } from "../pages/links";
import {
  createPage,
  moveItem,
  persistPage,
  renameItem,
} from "../pages/pageOperations";
import type { OperationsContext } from "../pages/pageOperations";
import { listTrash, restoreTrash, trashItem } from "../pages/trash";
import { searchPages } from "../search/searchPages";
import type { SearchablePage } from "../search/searchPages";
import type { LivePage } from "../sync/livePage";
import { LivePages, docJson } from "../sync/livePages";
import type { Subscriber } from "../sync/livePages";
import { WrittenStore } from "../sync/writtenStore";
import { readFavorites, setFavorite } from "./favorites";
import { loadIgnoreRule } from "./ignoreRules";
import { takeLock } from "./lockFile";
import { Presence } from "./presence";
import { RequestError } from "./requestError";
import { cachedText, pageFilePath, scanTree } from "./scanTree";
import type { FileCache, Tree } from "./scanTree";
import { treeChanges } from "./treeChanges";
import { prepareWorkspaceFolder, statePath } from "./workspaceFolder";

export interface Listener extends Subscriber {
  name: string;
}

export interface RuntimeLink {
  send: (message: ServerToRuntimeMessage) => void;
}

export interface HostOptions {
  saveDelayMs?: number;
  snapshotDelayMs?: number;
  saveMaxWaitMs?: number;
  snapshotMaxWaitMs?: number;
}

const runtimeUserId = "runtime";

export class WorkspaceHost {
  private tree: Tree;
  private seq = 0;
  private favorites: readonly string[] = [];
  private ops: Promise<unknown> = Promise.resolve();
  private queuedRescan: Promise<void> | null = null;
  private readonly cache: FileCache = new Map();
  private readonly texts = new Map<string, { source: string; text: string }>();
  private readonly listeners = new Map<Listener, Set<string>>();
  private readonly runtimes = new Set<RuntimeLink>();
  private readonly presence = new Presence();
  private readonly pages: LivePages;
  private readonly history: PageHistory;
  private readonly operations: OperationsContext;

  private constructor(
    readonly folder: string,
    readonly id: string,
    readonly name: string,
    written: WrittenStore,
    private readonly releaseLock: () => Promise<void>,
    options: HostOptions,
  ) {
    this.tree = {
      items: [],
      byPath: new Map(),
      byId: new Map(),
      order: new Map(),
    };
    this.history = new PageHistory(
      statePath(folder, "history"),
      statePath(folder, "tmp"),
    );
    this.pages = new LivePages({
      files: {
        folder,
        written,
        wrote: (path, content, version) => {
          this.wrote(path, content, version);
        },
      },
      history: this.history,
      filePathOf: (pageId) => {
        const item = this.tree.byId.get(pageId);
        return item === undefined ? null : pageFilePath(item.entry.path);
      },
      announce: (message) => {
        this.broadcast(message);
      },
      saved: (page, created) => {
        this.afterSave(page, created);
      },
      saveDelayMs: options.saveDelayMs ?? 1000,
      snapshotDelayMs: options.snapshotDelayMs ?? 120_000,
      saveMaxWaitMs: options.saveMaxWaitMs ?? 5000,
      snapshotMaxWaitMs: options.snapshotMaxWaitMs ?? 300_000,
    });
    this.operations = {
      root: folder,
      tree: () => this.tree,
      cache: this.cache,
      pages: this.pages,
      rescan: () => this.rescanNow(),
      wrote: (path, content) => {
        this.wrote(path, content, null);
      },
    };
  }

  static async open(
    folder: string,
    options: HostOptions = {},
  ): Promise<WorkspaceHost> {
    const workspace = await prepareWorkspaceFolder(folder);
    const releaseLock = await takeLock(statePath(folder, "lock"));
    try {
      const written = await WrittenStore.load(
        statePath(folder, "written.json"),
        statePath(folder, "tmp"),
      );
      const host = new WorkspaceHost(
        folder,
        workspace.id,
        workspace.name,
        written,
        releaseLock,
        options,
      );
      host.favorites = await readFavorites(folder);
      await host.rescanNow();
      await host.recover();
      return host;
    } catch (error) {
      await releaseLock();
      throw error;
    }
  }

  join(listener: Listener): void {
    this.listeners.set(listener, new Set());
    listener.send({
      v: 1,
      type: "workspace.joined",
      workspaceId: this.id,
      name: this.name,
      seq: this.seq,
      tree: this.tree.items.map((item) => item.entry),
    });
    listener.send({
      v: 1,
      type: "favorites.changed",
      pageIds: [...this.favorites],
    });
    for (const message of this.presence.all()) listener.send(message);
  }

  async leave(listener: Listener): Promise<void> {
    const pageIds = this.listeners.get(listener) ?? new Set();
    this.listeners.delete(listener);
    for (const message of this.presence.remove(listener.clientId)) {
      this.broadcast(message);
    }
    await Promise.all(
      [...pageIds].map((pageId) => this.pages.unsubscribe(listener, pageId)),
    );
  }

  attachRuntime(link: RuntimeLink): () => void {
    this.runtimes.add(link);
    return () => this.runtimes.delete(link);
  }

  async handle(listener: Listener, message: ClientMessage): Promise<void> {
    switch (message.type) {
      case "workspace.join":
        throw new RequestError("bad-message", "Already joined");
      case "page.subscribe":
        this.listeners.get(listener)?.add(message.pageId);
        await this.pages.subscribe(listener, message.pageId, message.version);
        return;
      case "page.unsubscribe":
        this.listeners.get(listener)?.delete(message.pageId);
        for (const changed of this.presence.remove(
          listener.clientId,
          message.pageId,
        )) {
          this.broadcast(changed);
        }
        await this.pages.unsubscribe(listener, message.pageId);
        return;
      case "page.steps":
        if (message.clientId !== listener.clientId) {
          throw new RequestError("forbidden", "Send steps as your own client");
        }
        await this.pages.receiveSteps(
          listener,
          message.pageId,
          message.version,
          message.steps,
        );
        return;
      case "presence.update":
        this.broadcast(
          this.presence.update(message.pageId, listener, message.selection),
        );
        return;
      case "page.create":
        await this.operate(() =>
          createPage(
            this.operations,
            message.pageId,
            message.parent,
            message.title,
          ),
        );
        return;
      case "page.rename":
        await this.operate(() =>
          renameItem(this.operations, message.path, message.title),
        );
        return;
      case "page.move":
        await this.operate(() =>
          moveItem(
            this.operations,
            message.path,
            message.parent,
            message.index,
          ),
        );
        return;
      case "page.trash":
        await this.operate(() => trashItem(this.operations, message.path));
        return;
      case "trash.restore":
        await this.operate(() =>
          restoreTrash(this.operations, message.trashId),
        );
        return;
      case "trash.list":
        listener.send({
          v: 1,
          type: "trash.listed",
          items: await listTrash(this.folder),
        });
        return;
      case "favorite.set":
        await this.operate(async () => {
          const item = this.tree.byId.get(message.pageId);
          if (item === undefined) {
            throw new RequestError("not-found", "No such page");
          }
          if (message.favorite) {
            await persistPage(this.operations, item, undefined);
          }
          this.favorites = await setFavorite(
            this.folder,
            message.pageId,
            message.favorite,
          );
        });
        for (const other of this.listeners.keys()) {
          if (other.userId !== listener.userId) continue;
          other.send({
            v: 1,
            type: "favorites.changed",
            pageIds: [...this.favorites],
          });
        }
        return;
      case "search.query":
        listener.send({
          v: 1,
          type: "search.results",
          query: message.query,
          results: searchPages(await this.searchable(), message.query),
        });
        return;
      case "history.list":
        listener.send({
          v: 1,
          type: "history.listed",
          pageId: message.pageId,
          entries: await this.history.list(message.pageId),
        });
        return;
      case "history.read":
        listener.send({
          v: 1,
          type: "history.version",
          pageId: message.pageId,
          entryId: message.entryId,
          doc: docJson(await this.historyDoc(message.pageId, message.entryId)),
        });
        return;
      case "history.restore":
        await this.pages.restore(
          message.pageId,
          await this.historyDoc(message.pageId, message.entryId),
          listener.userId,
        );
        return;
      case "chat.send":
      case "permission.answer":
      case "question.answer":
        throw new RequestError("bad-message", "Agents are not available yet");
    }
  }

  async receive(message: RuntimeToServerMessage): Promise<void> {
    switch (message.type) {
      case "file.changed": {
        const item =
          this.tree.byPath.get(message.path) ??
          this.tree.byPath.get(message.path.replace(/\.md$/, ""));
        const pageId = item?.entry.id ?? null;
        if (pageId !== null && message.path.endsWith(".md")) {
          await this.operate(() =>
            this.pages.takeIn(
              pageId,
              message.content,
              message.baseVersion,
              runtimeUserId,
            ),
          );
        }
        await this.rescanSoon();
        return;
      }
      case "file.moved":
      case "file.removed":
        await this.rescanSoon();
        return;
      case "runtime.hello":
      case "mirror.since":
      case "chat.event":
        return;
    }
  }

  liveDoc(pageId: string): ReturnType<LivePages["liveDoc"]> {
    return this.pages.liveDoc(pageId);
  }

  entries(): Tree["items"] {
    return this.tree.items;
  }

  async idle(): Promise<void> {
    await this.ops;
  }

  async close(): Promise<void> {
    await this.ops.catch(() => undefined);
    await this.pages.closeAll();
    this.runtimes.clear();
    await this.releaseLock();
  }

  private operate<T>(work: () => Promise<T>): Promise<T> {
    const result = this.ops.then(work);
    this.ops = result.catch(() => undefined);
    return result;
  }

  private rescanSoon(): Promise<void> {
    this.queuedRescan ??= this.operate(() => {
      this.queuedRescan = null;
      return this.rescanNow();
    });
    return this.queuedRescan;
  }

  private async rescanNow(): Promise<void> {
    const before = this.tree;
    const ignored = await loadIgnoreRule(this.folder);
    this.tree = await scanTree(
      this.folder,
      this.id,
      ignored,
      this.cache,
      before,
    );
    const changes = treeChanges(before, this.tree);
    if (changes.length > 0) {
      this.seq += 1;
      this.broadcast({ v: 1, type: "tree.changed", seq: this.seq, changes });
    }
    for (const pageId of this.pages.syncPaths()) {
      await this.pages.drop(pageId, true);
    }
  }

  private async recover(): Promise<void> {
    const names = await readdir(statePath(this.folder, "log")).catch(
      (): string[] => [],
    );
    for (const name of names) {
      const pageId = name.replace(/\.base$/, "");
      if (pageId === name || !this.tree.byId.has(pageId)) continue;
      await this.pages.withPage(pageId, () => Promise.resolve());
    }
    await this.rescanNow();
  }

  private afterSave(page: LivePage, created: boolean): void {
    const missing = hrefTargets(page.doc, page.path).filter((target) => {
      const item = this.tree.byPath.get(target.replace(/\.md$/, ""));
      return (
        target.endsWith(".md") &&
        item?.entry.kind === "page" &&
        !item.entry.path.endsWith(".md")
      );
    });
    if (!created && missing.length === 0) return;
    this.operate(async () => {
      for (const target of missing) {
        const id = this.tree.byPath.get(target.replace(/\.md$/, ""))?.entry.id;
        if (id) await this.pages.rewriteFrontmatter(id, (text) => text);
      }
      await this.rescanNow();
    }).catch((error: unknown) => {
      console.error("Could not update the tree after a save", error);
    });
  }

  private plainText(path: string, source: string): string {
    const known = this.texts.get(path);
    if (known?.source === source) return known.text;
    const doc = readPage(source).markdown.doc;
    const text = doc.textBetween(0, doc.content.size, "\n", " ");
    this.texts.set(path, { source, text });
    return text;
  }

  private async searchable(): Promise<SearchablePage[]> {
    const pages: SearchablePage[] = [];
    for (const item of this.tree.items) {
      const pageId = item.entry.id;
      if (item.entry.kind !== "page" || pageId === null) continue;
      const live = this.pages.liveDoc(pageId);
      const path = item.entry.path;
      let text = "";
      if (live !== null) {
        text = live.textBetween(0, live.content.size, "\n", " ");
      } else if (path.endsWith(".md")) {
        const file = await cachedText(this.folder, path, this.cache).catch(
          () => null,
        );
        text = file === null ? "" : this.plainText(path, file.text);
      }
      pages.push({ path, pageId, title: item.entry.title, text });
    }
    return pages;
  }

  private async historyDoc(pageId: string, entryId: string): Promise<Node> {
    return readPage(await this.history.read(pageId, entryId)).markdown.doc;
  }

  private wrote(path: string, content: string, version: number | null): void {
    this.seq += 1;
    for (const runtime of this.runtimes) {
      runtime.send({
        v: 1,
        type: "file.update",
        seq: this.seq,
        path,
        content,
        version,
      });
    }
  }

  private broadcast(message: ServerMessage): void {
    for (const listener of this.listeners.keys()) listener.send(message);
  }
}
