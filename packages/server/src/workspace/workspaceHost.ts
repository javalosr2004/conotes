import { ownerAccess } from "@conotes/core";
import type { ClientMessage, ServerMessage } from "@conotes/protocol";
import { WorkspaceAccess } from "../access/workspaceAccess";
import { AgentWork, isAgentRequest } from "../agents/agentWork";
import { systemClock } from "../jobs/clock";
import { Computers } from "../agents/computers";
import type { RuntimeConnection } from "../agents/runtimeInbox";
import type { Person, RuntimeLink } from "../agents/runtimes";
import { StateFiles } from "../disk/stateFiles";
import { answerHistory } from "../history/historyRequests";
import { PageHistory } from "../history/pageHistory";
import { Backlinks } from "../pages/backlinks";
import { folderPagesLinkedFrom } from "../pages/links";
import { persistPageById, persistRenumbered } from "../pages/pageOperations";
import type { OperationsContext } from "../pages/pageOperations";
import { trashContent } from "../pages/trash";
import { answerTreeRequest, isTreeRequest } from "../pages/treeRequests";
import type { AnswerTree } from "../pages/treeRequests";
import { searchPages } from "../search/searchPages";
import { PageTexts } from "../search/pageTexts";
import type { LivePage } from "../sync/livePage";
import { LivePages } from "../sync/livePages";
import { WrittenStore } from "../sync/writtenStore";
import { hostMirrors } from "../mirror/hostMirrors";
import type { MirrorWrites } from "../mirror/mirrorWrites";
import { MirrorIndex } from "../mirror/mirrorIndex";
import { markFavorite, readFavorites } from "./favorites";
import { loadIgnoreRule } from "./ignoreRules";
import { takeLock } from "./lockFile";
import { OpenPages } from "./openPages";
import { mapSelection, Presence } from "./presence";
import { Tabs, type HostOptions, type Listener } from "./tabs";
import { needsTeam, RequestError } from "./requestError";
import { MissingPages } from "./missingPages";
import { emptyTree, pageAtPath, pageFilePath, scanTree } from "./scanTree";
import type { FileCache, Tree } from "./scanTree";
import { treeChanges } from "./treeChanges";
import { catchUpOnOpen } from "./catchUpOnOpen";
import { prepareWorkspaceFolder, statePath } from "./workspaceFolder";

export type { AccessRequest, HostOptions, Listener } from "./tabs";

export class WorkspaceHost {
  private tree: Tree;
  private seq = 0;
  private favorites: readonly string[] = [];
  private ops: Promise<unknown> = Promise.resolve();
  private queuedRescan: Promise<void> | null = null;
  private readonly cache: FileCache = new Map();
  private readonly missing: MissingPages;
  private readonly tabs: Tabs;
  readonly agents: AgentWork;
  private readonly presence = new Presence();
  private readonly pages: LivePages;
  private readonly history: PageHistory;
  private readonly operations: OperationsContext;
  readonly links: Backlinks;
  private readonly texts: PageTexts;
  readonly files: MirrorWrites;
  readonly computers: Computers;
  private readonly open: OpenPages;
  readonly access: WorkspaceAccess;

  private constructor(
    readonly folder: string,
    readonly id: string,
    readonly name: string,
    readonly state: StateFiles,
    written: WrittenStore,
    index: MirrorIndex,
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
    this.tree = emptyTree();
    this.history = new PageHistory(state);
    const filePathOf = (pageId: string): string | null => {
      const item = this.tree.byId.get(pageId);
      return item === undefined ? null : pageFilePath(item.entry.path);
    };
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
      filePathOf,
      announce: (message) => {
        this.broadcast(message);
      },
      saved: (page, created) => {
        this.afterSave(page, created);
      },
      settled: (page) => {
        this.agents.settled(page);
      },
      loaded: (page) => {
        this.agents.mentions.pageLoaded(page);
      },
      applied: (page, steps, before, author) => {
        this.presence.moved(page.id, steps);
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
    const wroteFile = (path: string, content: string | null): void => {
      this.wrote(path, content, null);
    };
    const mirrors = hostMirrors({
      folder,
      index,
      state,
      written,
      cache: this.cache,
      access: this.access,
      tree: () => this.tree,
      chatsRunOn: (mirror) => this.agents.chatsRunOn(mirror),
      wrote: wroteFile,
      rescan: () => this.rescanSoon(),
    });
    this.files = mirrors.writes;
    this.agents = new AgentWork(
      {
        folder,
        state,
        pages: this.pages,
        history: this.history,
        presence: this.presence,
        pageAt: (path) => pageAtPath(this.tree, path),
        pathOf: filePathOf,
        tree: () => this.tree,
        answerTree: (...request) => this.answerTree(...request),
        workspaceRole: (userId) => this.access.workspaceRole(userId),
        roleAt: (userId, path) => this.access.roleAt(userId, path),
        roleOn: (userId, pageId) => this.access.roleOn(userId, pageId),
        people: options.people ?? (() => []),
        isMember: (userId) => this.access.readsAll(userId),
        nameOf: (userId) =>
          options.nameOf?.(userId) ??
          this.tabs.ofUser(userId)[0]?.name ??
          userId,
        tabs: () => this.tabs.all(),
        broadcast: (message) => {
          this.broadcast(message);
        },
        wrote: wroteFile,
        rescan: () => this.rescanSoon(),
        teamEdits: options.teamEdits,
        mirrors: mirrors.writes,
        plugins: options.plugins ?? null,
      },
      { clock: options.clock ?? systemClock, workspaceId: id },
    );
    this.computers = new Computers(this.agents, mirrors.writes, name);
    this.open = new OpenPages({
      tabs: this.tabs,
      pages: this.pages,
      presence: this.presence,
      access: this.access,
      tree: () => this.tree,
      links: () => this.links,
      opened: (listener, pageId) => this.agents.subscribed(listener, pageId),
      broadcast: (message) => {
        this.broadcast(message);
      },
    });
    this.operations = {
      root: folder,
      state,
      tree: () => this.tree,
      cache: this.cache,
      pages: this.pages,
      rescan: () => this.rescanNow(),
      wrote: wroteFile,
      access: this.access,
    };
    this.links = new Backlinks(this.operations, this.tabs, this.access);
  }

  static async open(
    folder: string,
    options: HostOptions = {},
  ): Promise<WorkspaceHost> {
    const { stateHome = folder, identity } = options;
    const workspace = await prepareWorkspaceFolder(folder, identity);
    const releaseLock = await takeLock(statePath(stateHome, "lock"));
    try {
      const state = await StateFiles.load(stateHome);
      const host = new WorkspaceHost(
        folder,
        workspace.id,
        workspace.name,
        state,
        await WrittenStore.load(state),
        new MirrorIndex(folder),
        releaseLock,
        options,
      );
      host.favorites = await readFavorites(stateHome);
      await host.rescanNow();
      await catchUpOnOpen({
        folder: stateHome,
        tree: () => host.tree,
        pages: host.pages,
        pause: state.pause,
        rescan: () => host.rescanNow(),
      });
      host.agents.runtimes.listed(options.computers, workspace.name);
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
    await this.agents.joined(listener);
  }

  async leave(listener: Listener): Promise<void> {
    this.agents.left(listener);
    await this.open.leave(listener);
  }

  attachRuntime(owner: Person, link: RuntimeLink): RuntimeConnection {
    return this.computers.attach(owner, link, false);
  }

  handle(listener: Listener, message: ClientMessage): Promise<void> {
    return this.tabs.during(listener, message, () =>
      this.answer(listener, message),
    );
  }

  private async answer(
    listener: Listener,
    message: ClientMessage,
  ): Promise<void> {
    if (isAgentRequest(message)) return this.agents.handle(listener, message);
    if (isTreeRequest(message)) return this.answerTree(listener, message);
    switch (message.type) {
      case "workspace.join":
        throw new RequestError("bad-message", "Already joined");
      case "page.subscribe":
        return this.open.open(listener, message.pageId, message.version);
      case "page.unsubscribe":
        return this.open.close(listener, message.pageId);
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
        await this.pages.inOrder(message.pageId, (page) => {
          const since = page.mappingSince(message.version);
          const at = mapSelection(message.selection, since);
          this.broadcast(this.presence.update(page.id, listener, at));
        });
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
      case "search.query": {
        const pages = await this.texts.searchable(this.tree);
        const results = searchPages(pages, message.query).filter((result) =>
          this.access.roleOn(listener.userId, result.pageId),
        );
        listener.send({
          v: 1,
          type: "search.results",
          query: message.query,
          results,
        });
        return;
      }
      case "history.list":
      case "history.read":
      case "history.restore":
        return answerHistory(this.history, this.pages, listener, message);
      case "access.list":
      case "member.add":
      case "member.setRole":
      case "member.remove":
      case "invitation.create":
      case "invitation.revoke":
      case "link.create":
      case "link.revoke":
      case "grant.set":
        return (this.options.accessRequests ?? needsTeam)(listener, message);
      case "runtime.forget":
        return (this.options.runtimeRequests ?? needsTeam)(listener, message);
    }
  }

  private async answerTree(
    ...[listener, message]: Parameters<AnswerTree>
  ): Promise<void> {
    this.access.check(listener.userId, message);
    const operate = (work: () => Promise<void>) => this.operate(work);
    await answerTreeRequest(this.operations, operate, listener, message);
  }

  async accessChanged(userId: string): Promise<void> {
    this.tabs.accessChanged(userId);
    this.links.resend(this.tabs.ofUser(userId));
    this.open.dropUnreadable(this.tabs.ofUser(userId), this.tree);
    await this.agents.accessChanged(userId);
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
    const tabs = await this.tabs.end();
    await Promise.allSettled(tabs.map((tab) => this.leave(tab)));
    await this.ops.catch(() => undefined);
    this.files.feed.close();
    this.agents.close();
    await this.pages.closeAll();
    await this.agents.idle();
    await this.state.drain();
    await this.releaseLock();
  }

  private operate<T>(work: () => Promise<T>): Promise<T> {
    const result = this.ops.then(() => this.state.pause.during(work));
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
      this.open.dropUnreadable(this.tabs.all(), before);
    }
    this.pages.syncPaths();
    this.links.sync();
    await persistRenumbered(this.operations, scanned.renumbered);
    this.files.feed.refreshSoon();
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

  private afterSave(page: LivePage, created: boolean): void {
    this.links.saved(page);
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
    this.agents.runtimes.sendLocal({
      v: 1,
      type: "file.update",
      seq: this.seq,
      path,
      content,
      version,
    });
    this.files.feed.wrote(path, content, version);
  }

  private broadcast(message: ServerMessage): void {
    this.tabs.broadcast(message);
  }
}
