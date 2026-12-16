import { readdir } from "node:fs/promises";
import { withoutMarkdownExtension } from "@conotes/core";
import type { ClientMessage, ServerMessage } from "@conotes/protocol";
import { AgentWork, isAgentRequest } from "../agents/agentWork";
import type { RuntimeConnection } from "../agents/agentWork";
import type { Role } from "../agents/agentContext";
import type { Person, RuntimeLink } from "../agents/runtimes";
import { answerHistory } from "../history/historyRequests";
import { PageHistory } from "../history/pageHistory";
import { folderPagesLinkedFrom } from "../pages/links";
import { createPage, moveItem, renameItem } from "../pages/pageOperations";
import type { OperationsContext } from "../pages/pageOperations";
import {
  listTrash,
  restoreTrash,
  trashContent,
  trashItem,
} from "../pages/trash";
import { searchPages } from "../search/searchPages";
import { PageTexts } from "../search/pageTexts";
import type { LivePage } from "../sync/livePage";
import { LivePages } from "../sync/livePages";
import type { Subscriber } from "../sync/livePages";
import { WrittenStore } from "../sync/writtenStore";
import { markFavorite, readFavorites } from "./favorites";
import { loadIgnoreRule } from "./ignoreRules";
import { takeLock } from "./lockFile";
import { Presence } from "./presence";
import { RequestError } from "./requestError";
import { MissingPages } from "./missingPages";
import { pageFilePath, scanTree } from "./scanTree";
import type { FileCache, Tree } from "./scanTree";
import { treeChanges } from "./treeChanges";
import { prepareWorkspaceFolder, statePath } from "./workspaceFolder";

export interface Listener extends Subscriber {
  name: string;
  close?: () => void;
}

const maxPagesPerTab = 32;

export interface HostOptions {
  saveDelayMs?: number;
  snapshotDelayMs?: number;
  saveMaxWaitMs?: number;
  snapshotMaxWaitMs?: number;
  missingGraceMs?: number;
  roleOf?: (userId: string) => Role;
}

export class WorkspaceHost {
  private tree: Tree;
  private seq = 0;
  private favorites: readonly string[] = [];
  private ops: Promise<unknown> = Promise.resolve();
  private queuedRescan: Promise<void> | null = null;
  private readonly cache: FileCache = new Map();
  private readonly missing: MissingPages;
  private readonly listeners = new Map<Listener, Set<string>>();
  private readonly agents: AgentWork;
  private readonly presence = new Presence();
  private readonly pages: LivePages;
  private readonly history: PageHistory;
  private readonly operations: OperationsContext;
  private readonly texts: PageTexts;

  private constructor(
    readonly folder: string,
    readonly id: string,
    readonly name: string,
    written: WrittenStore,
    private readonly releaseLock: () => Promise<void>,
    options: HostOptions,
  ) {
    this.missing = new MissingPages(
      options.missingGraceMs ?? 10_000,
      (pageId) => {
        this.operate(() => this.settleMissing(pageId)).catch(
          (error: unknown) => {
            console.error("Could not settle a missing page", error);
          },
        );
      },
    );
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
      settled: (page) => {
        this.agents.settled(page);
      },
      applied: (page, steps, before, author) => {
        this.agents.applied(page, steps, before, author);
      },
      saveDelayMs: options.saveDelayMs ?? 1000,
      snapshotDelayMs: options.snapshotDelayMs ?? 120_000,
      saveMaxWaitMs: options.saveMaxWaitMs ?? 5000,
      snapshotMaxWaitMs: options.snapshotMaxWaitMs ?? 300_000,
    });
    this.texts = new PageTexts(folder, this.cache, (pageId) =>
      this.pages.liveDoc(pageId),
    );
    this.agents = new AgentWork({
      folder,
      pages: this.pages,
      history: this.history,
      presence: this.presence,
      pageAt: (path) => this.pageAt(path),
      pathOf: (pageId) => {
        const item = this.tree.byId.get(pageId);
        return item === undefined ? null : pageFilePath(item.entry.path);
      },
      roleOf: options.roleOf ?? (() => "owner"),
      nameOf: (userId) =>
        [...this.listeners.keys()].find((tab) => tab.userId === userId)?.name ??
        userId,
      tabs: () => this.listeners.keys(),
      broadcast: (message) => {
        this.broadcast(message);
      },
      wrote: (path, content) => {
        this.wrote(path, content, null);
      },
      rescan: () => this.rescanSoon(),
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
      await host.agents.load();
      return host;
    } catch (error) {
      await releaseLock();
      throw error;
    }
  }

  async join(listener: Listener): Promise<void> {
    for (const other of this.listeners.keys()) {
      if (other.clientId !== listener.clientId) continue;
      if (other.userId !== listener.userId) {
        throw new RequestError("forbidden", "That tab id is in use");
      }
      await this.leave(other);
      other.close?.();
    }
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
    this.agents.joined(listener);
  }

  async leave(listener: Listener): Promise<void> {
    const pageIds = this.listeners.get(listener) ?? new Set();
    this.listeners.delete(listener);
    this.agents.left(listener);
    for (const message of this.presence.remove(listener.clientId)) {
      this.broadcast(message);
    }
    await Promise.all(
      [...pageIds].map((pageId) => this.pages.unsubscribe(listener, pageId)),
    );
  }

  attachRuntime(owner: Person, link: RuntimeLink): RuntimeConnection {
    return this.agents.attach(owner, link);
  }

  async handle(listener: Listener, message: ClientMessage): Promise<void> {
    if (isAgentRequest(message)) {
      await this.agents.handle(listener, message);
      return;
    }
    switch (message.type) {
      case "workspace.join":
        throw new RequestError("bad-message", "Already joined");
      case "page.subscribe": {
        const open = this.listeners.get(listener);
        if (
          open !== undefined &&
          !open.has(message.pageId) &&
          open.size >= maxPagesPerTab
        ) {
          throw new RequestError(
            "too-large",
            "This tab has too many pages open",
          );
        }
        open?.add(message.pageId);
        await this.pages.subscribe(listener, message.pageId, message.version);
        await this.agents.subscribed(listener, message.pageId);
        return;
      }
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
        this.favorites = await this.operate(() =>
          markFavorite(this.operations, message.pageId, message.favorite),
        );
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
          results: searchPages(
            await this.texts.searchable(this.tree),
            message.query,
          ),
        });
        return;
      case "history.list":
      case "history.read":
      case "history.restore":
        await answerHistory(this.history, this.pages, listener, message);
        return;
    }
  }

  private pageAt(path: string): { pageId: string; path: string } | null {
    const item =
      this.tree.byPath.get(path) ??
      this.tree.byPath.get(withoutMarkdownExtension(path));
    const pageId = item?.entry.id ?? null;
    return item === undefined || pageId === null
      ? null
      : { pageId, path: pageFilePath(item.entry.path) };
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
    this.agents.close();
    await this.pages.closeAll();
    await this.agents.idle();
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
    const scanned = await scanTree(
      this.folder,
      this.id,
      ignored,
      this.cache,
      before,
      this.missing.heldPaths(),
    );
    this.tree = this.missing.hold(before, scanned, this.pages.loadedIds());
    const changes = treeChanges(before, this.tree);
    if (changes.length > 0) {
      this.seq += 1;
      this.broadcast({ v: 1, type: "tree.changed", seq: this.seq, changes });
    }
    this.pages.syncPaths();
  }

  private async settleMissing(pageId: string): Promise<void> {
    const item = this.missing.take(pageId);
    if (item === undefined) return;
    const unsaved = await this.pages.unsavedContent(pageId);
    if (unsaved !== null) {
      await trashContent(
        this.folder,
        item.entry.path,
        item.entry.title,
        unsaved,
      );
    }
    await this.pages.gone(
      pageId,
      item.entry.title,
      "deleted",
      unsaved !== null,
    );
    await this.rescanNow();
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
    const folders = folderPagesLinkedFrom(page.doc, page.path, this.tree);
    if (!created && folders.length === 0) return;
    this.operate(async () => {
      for (const id of folders) {
        await this.pages.rewriteFrontmatter(id, (text) => text);
      }
      await this.rescanNow();
    }).catch((error: unknown) => {
      console.error("Could not update the tree after a save", error);
    });
  }

  private wrote(
    path: string,
    content: string | null,
    version: number | null,
  ): void {
    this.seq += 1;
    this.agents.runtimes.sendAll({
      v: 1,
      type: "file.update",
      seq: this.seq,
      path,
      content,
      version,
    });
  }

  private broadcast(message: ServerMessage): void {
    for (const listener of this.listeners.keys()) {
      try {
        listener.send(message);
      } catch (error) {
        console.error("Could not send to one tab", error);
      }
    }
  }
}
