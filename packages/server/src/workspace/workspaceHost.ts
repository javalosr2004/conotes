import { readdir } from "node:fs/promises";
import { ownerAccess, withoutMarkdownExtension } from "@conotes/core";
import type { ClientMessage, ServerMessage } from "@conotes/protocol";
import { WorkspaceAccess } from "../access/workspaceAccess";
import { AgentWork, isAgentRequest } from "../agents/agentWork";
import type { RuntimeConnection } from "../agents/runtimeInbox";
import type { Person, RuntimeLink } from "../agents/runtimes";
import { StateFiles } from "../disk/stateFiles";
import { answerHistory } from "../history/historyRequests";
import { PageHistory } from "../history/pageHistory";
import { folderPagesLinkedFrom } from "../pages/links";
import { persistPageById } from "../pages/pageOperations";
import type { OperationsContext } from "../pages/pageOperations";
import { trashContent } from "../pages/trash";
import { answerTreeRequest } from "../pages/treeRequests";
import { searchPages } from "../search/searchPages";
import { PageTexts } from "../search/pageTexts";
import type { LivePage } from "../sync/livePage";
import { LivePages } from "../sync/livePages";
import { WrittenStore } from "../sync/writtenStore";
import { markFavorite, readFavorites } from "./favorites";
import { loadIgnoreRule } from "./ignoreRules";
import { takeLock } from "./lockFile";
import { Presence } from "./presence";
import { Tabs } from "./tabs";
import type { HostOptions, Listener } from "./tabs";
import { RequestError } from "./requestError";
import { MissingPages } from "./missingPages";
import { pageFilePath, scanTree } from "./scanTree";
import type { FileCache, Tree } from "./scanTree";
import { treeChanges } from "./treeChanges";
import { prepareWorkspaceFolder, statePath } from "./workspaceFolder";

export type { AccessRequest, HostOptions, Listener } from "./tabs";

const maxPagesPerTab = 32;

export class WorkspaceHost {
  private tree: Tree;
  private seq = 0;
  private favorites: readonly string[] = [];
  private ops: Promise<unknown> = Promise.resolve();
  private queuedRescan: Promise<void> | null = null;
  private readonly cache: FileCache = new Map();
  private readonly missing: MissingPages;
  private readonly tabs: Tabs;
  private readonly agents: AgentWork;
  private readonly presence = new Presence();
  private readonly pages: LivePages;
  private readonly history: PageHistory;
  private readonly operations: OperationsContext;
  private readonly texts: PageTexts;
  readonly access: WorkspaceAccess;

  private constructor(
    readonly folder: string,
    readonly id: string,
    readonly name: string,
    readonly state: StateFiles,
    written: WrittenStore,
    private readonly releaseLock: () => Promise<void>,
    private readonly options: HostOptions,
  ) {
    this.access = new WorkspaceAccess(
      options.accessOf ?? (() => ownerAccess),
      () => this.tree,
    );
    this.tabs = new Tabs(this.access);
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
    this.history = new PageHistory(state);
    this.pages = new LivePages({
      files: {
        folder,
        state,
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
      state,
      pages: this.pages,
      history: this.history,
      presence: this.presence,
      pageAt: (path) => this.pageAt(path),
      pathOf: (pageId) => {
        const item = this.tree.byId.get(pageId);
        return item === undefined ? null : pageFilePath(item.entry.path);
      },
      workspaceRole: (userId) => this.access.workspaceRole(userId),
      roleAt: (userId, path) => this.access.roleAt(userId, path),
      isMember: (userId) => this.access.readsAll(userId),
      nameOf: (userId) => this.tabs.ofUser(userId)[0]?.name ?? userId,
      tabs: () => this.tabs.all(),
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
      state,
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
    const workspace = await prepareWorkspaceFolder(folder, options.identity);
    const releaseLock = await takeLock(statePath(folder, "lock"));
    try {
      const state = await StateFiles.load(folder);
      const host = new WorkspaceHost(
        folder,
        workspace.id,
        workspace.name,
        state,
        await WrittenStore.load(state),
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
    if (!this.access.mayJoin(listener.userId)) {
      throw new RequestError("forbidden", "You cannot open this workspace");
    }
    for (const other of [...this.tabs.all()]) {
      if (other.clientId !== listener.clientId) continue;
      if (other.userId !== listener.userId) {
        throw new RequestError("forbidden", "That tab id is in use");
      }
      await this.leave(other);
      other.close?.();
    }
    this.tabs.add(listener);
    listener.send({
      v: 1,
      type: "workspace.joined",
      workspaceId: this.id,
      name: this.name,
      seq: this.seq,
      tree: this.access.treeFor(listener.userId).map((item) => item.entry),
    });
    this.tabs.sendAccess(listener);
    listener.send({
      v: 1,
      type: "favorites.changed",
      pageIds: this.access.readsAll(listener.userId) ? [...this.favorites] : [],
    });
    for (const message of this.presence.all()) {
      this.tabs.sendTo(listener, message);
    }
    this.agents.joined(listener);
  }

  async leave(listener: Listener): Promise<void> {
    const pageIds = this.tabs.remove(listener);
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
    this.access.check(listener.userId, message);
    if (isAgentRequest(message)) {
      await this.agents.handle(listener, message);
      return;
    }
    switch (message.type) {
      case "workspace.join":
        throw new RequestError("bad-message", "Already joined");
      case "page.subscribe": {
        const open = this.tabs.pagesOf(listener);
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
        if (this.tabs.pagesOf(listener)?.has(message.pageId) !== true) {
          await this.pages.unsubscribe(listener, message.pageId);
          return;
        }
        await this.agents.subscribed(listener, message.pageId);
        return;
      }
      case "page.unsubscribe":
        await this.closePage(listener, message.pageId);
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
      case "page.rename":
      case "page.move":
      case "page.trash":
      case "trash.restore":
      case "trash.list":
        await answerTreeRequest(
          this.operations,
          (work) => this.operate(work),
          listener,
          message,
        );
        return;
      case "favorite.set":
        this.favorites = await this.operate(() =>
          markFavorite(this.operations, message.pageId, message.favorite),
        );
        for (const other of this.tabs.ofUser(listener.userId)) {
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
          ).filter(
            (result) =>
              this.access.roleOn(listener.userId, result.pageId) !== null,
          ),
        });
        return;
      case "history.list":
      case "history.read":
      case "history.restore":
        await answerHistory(this.history, this.pages, listener, message);
        return;
      case "access.list":
      case "member.setRole":
      case "member.remove":
      case "invitation.create":
      case "invitation.revoke":
      case "link.create":
      case "link.revoke":
      case "grant.set":
        if (this.options.accessRequests !== undefined) {
          await this.options.accessRequests(listener, message);
          return;
        }
        throw new RequestError("forbidden", "This needs a team server");
      case "runtime.share":
      case "runtime.forget":
      case "agent.signIn":
      case "agent.signInSecret":
        throw new RequestError("forbidden", "This needs a team server");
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

  accessChanged(userId: string): void {
    this.tabs.accessChanged(userId);
    this.dropUnreadable(this.tabs.ofUser(userId), this.tree);
  }

  private dropUnreadable(listeners: Iterable<Listener>, titles: Tree): void {
    for (const listener of [...listeners]) {
      for (const pageId of [...(this.tabs.pagesOf(listener) ?? [])]) {
        if (
          !this.tree.byId.has(pageId) ||
          this.access.roleOn(listener.userId, pageId) !== null
        ) {
          continue;
        }
        this.closePage(listener, pageId).catch((error: unknown) => {
          console.error("Could not close a page that is no longer shared", error);
        });
        listener.send({
          v: 1,
          type: "page.gone",
          pageId,
          title: titles.byId.get(pageId)?.entry.title ?? "",
          reason: "unshared",
          keptInTrash: false,
        });
      }
    }
  }

  private async closePage(listener: Listener, pageId: string): Promise<void> {
    this.tabs.pagesOf(listener)?.delete(pageId);
    for (const changed of this.presence.remove(listener.clientId, pageId)) {
      this.broadcast(changed);
    }
    await this.pages.unsubscribe(listener, pageId);
  }

  async persistPageId(pageId: string): Promise<void> {
    await this.operate(() => persistPageById(this.operations, pageId));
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
    await this.state.drain();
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
      this.dropUnreadable(this.tabs.all(), before);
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
    this.tabs.broadcast(message);
  }
}
