import { writePage } from "@conotes/core";
import type { HistoryEntry, ServerMessage, StepJson } from "@conotes/protocol";
import type { Node } from "prosemirror-model";
import type { PageHistory } from "../history/pageHistory";
import { RequestError } from "../workspace/requestError";
import { parseSteps } from "./livePage";
import type { AppliedListener, Author, StepsBatch, LivePage } from "./livePage";
import {
  loadPage,
  savePage,
  serverAuthor,
  serverUserId,
  takeInFile,
  writeBack,
} from "./pageFiles";
import type { PageFilesContext } from "./pageFiles";
import { join } from "node:path";
import { readTextOrNull, sha256 } from "../disk/files";

export interface TakenFile {
  content: string;
  baseVersion: number | null;
  before?: string | null | undefined;
}

export interface Subscriber {
  clientId: string;
  userId: string;
  send: (message: ServerMessage) => void;
}

interface Session {
  page: LivePage;
  subscribers: Set<Subscriber>;
  queue: Promise<unknown>;
  timers: NodeJS.Timeout[];
  users: number;
  saveBy: number | null;
  snapshotBy: number | null;
  unreportedSince: number | null;
}

const reportGraceMs = 500;

export interface LivePagesContext {
  files: PageFilesContext;
  history: PageHistory;
  filePathOf: (pageId: string) => string | null;
  announce: (message: ServerMessage) => void;
  saved: (page: LivePage, created: boolean) => void;
  settled: (page: LivePage) => void;
  applied: AppliedListener;
  saveDelayMs: number;
  snapshotDelayMs: number;
  saveMaxWaitMs: number;
  snapshotMaxWaitMs: number;
}

type DocJson = Extract<ServerMessage, { type: "page.snapshot" }>["doc"];

export function docJson(doc: Node): DocJson {
  const json: unknown = doc.toJSON();
  if (typeof json === "object" && json !== null && !Array.isArray(json)) {
    return { ...json, type: "doc" };
  }
  throw new Error("A document did not serialize to an object");
}

export class LivePages {
  private readonly sessions = new Map<string, Promise<Session>>();
  private readonly loaded = new Map<string, Session>();

  constructor(private readonly context: LivePagesContext) {}

  liveDoc(pageId: string): Node | null {
    return this.loaded.get(pageId)?.page.doc ?? null;
  }

  liveVersion(pageId: string): number | null {
    return this.loaded.get(pageId)?.page.version ?? null;
  }

  async subscribe(
    subscriber: Subscriber,
    pageId: string,
    version: number | undefined,
  ): Promise<void> {
    const session = await this.acquire(pageId);
    session.subscribers.add(subscriber);
    await this.run(session, (page) => {
      const batches = version === undefined ? null : page.stepsSince(version);
      if (batches === null) {
        subscriber.send({
          v: 1,
          type: "page.snapshot",
          pageId,
          version: page.version,
          doc: docJson(page.doc),
        });
      }
      for (const batch of batches ?? []) {
        subscriber.send({ v: 1, type: "page.steps", pageId, ...batch });
      }
      if (page.conflicts.length > 0) {
        subscriber.send(this.conflictsMessage(page));
      }
      return Promise.resolve();
    });
  }

  async unsubscribe(subscriber: Subscriber, pageId: string): Promise<void> {
    const session = this.loaded.get(pageId);
    if (!session?.subscribers.delete(subscriber)) {
      return;
    }
    if (session.subscribers.size === 0) await this.close(session, true);
  }

  async receiveSteps(
    subscriber: Subscriber,
    pageId: string,
    version: number,
    steps: readonly StepJson[],
  ): Promise<void> {
    const session = this.loaded.get(pageId);
    if (!session?.subscribers.has(subscriber)) {
      throw new RequestError(
        "not-subscribed",
        "This tab was not following the page",
      );
    }
    await this.run(session, async (page) => {
      if (version < page.version) return;
      if (version > page.version) {
        throw new RequestError("bad-message", "That version is in the future");
      }
      const batch = await page.applySteps(
        version,
        { clientId: subscriber.clientId, userId: subscriber.userId },
        parseSteps(steps),
      );
      this.deliver(session, batch);
    });
  }

  async takeIn(
    pageId: string,
    file: TakenFile,
    author: Author,
    fromAgent = false,
    alreadyIn: (page: LivePage) => void = () => undefined,
  ): Promise<number | null> {
    const { content, baseVersion } = file;
    const session = this.loaded.get(pageId);
    if (session === undefined && !fromAgent) return null;
    const work = async (page: LivePage): Promise<number> => {
      const onDisk = fromAgent
        ? content
        : await readTextOrNull(join(this.context.files.folder, page.path));
      if (onDisk !== content) return page.version;
      if (sha256(content) === page.disk.hash) {
        alreadyIn(page);
        return page.version;
      }
      const base = page.writtenDoc(baseVersion, file.before);
      const batch = await takeInFile(page, content, base, author);
      if (batch === null) alreadyIn(page);
      const live = this.loaded.get(pageId);
      if (live !== undefined) {
        live.unreportedSince = null;
        this.deliver(live, batch);
      }
      return page.version;
    };
    return session === undefined
      ? this.withPage(pageId, work)
      : this.run(session, work);
  }

  async applyAs(
    pageId: string,
    author: Author,
    target: (page: LivePage) => Node | null,
  ): Promise<number> {
    return this.withPage(pageId, async (page) => {
      const doc = target(page);
      const batch = doc === null ? null : await page.applyDoc(doc, author);
      const session = this.loaded.get(pageId);
      if (session !== undefined) this.deliver(session, batch);
      return page.version;
    });
  }

  async writeBack(pageId: string): Promise<void> {
    await this.withPage(pageId, (page) => writeBack(this.context.files, page));
  }

  async hold(pageId: string): Promise<() => Promise<void>> {
    const session = await this.acquire(pageId);
    session.users += 1;
    let released = false;
    return async () => {
      if (released) return;
      released = true;
      session.users -= 1;
      if (session.subscribers.size === 0 && session.users === 0) {
        await this.close(session, false);
      }
    };
  }

  subscribers(pageId: string): Subscriber[] {
    return [...(this.loaded.get(pageId)?.subscribers ?? [])];
  }

  async withPage<T>(
    pageId: string,
    work: (page: LivePage) => Promise<T>,
  ): Promise<T> {
    const session = await this.acquire(pageId);
    session.users += 1;
    try {
      return await this.run(session, work);
    } finally {
      session.users -= 1;
      if (session.subscribers.size === 0) await this.close(session, false);
    }
  }

  async restore(pageId: string, doc: Node, userId: string): Promise<void> {
    await this.withPage(pageId, async (page) => {
      await this.snapshot(page, true);
      const batch = await page.applyDoc(doc, {
        clientId: serverUserId,
        userId,
      });
      const session = this.loaded.get(pageId);
      if (session !== undefined) this.deliver(session, batch);
    });
  }

  async applyServerSteps(
    pageId: string,
    steps: (page: LivePage) => ReturnType<typeof parseSteps>,
  ): Promise<void> {
    await this.withPage(pageId, async (page) => {
      const list = steps(page);
      if (list.length === 0) return;
      const batch = await page.applySteps(page.version, serverAuthor, list);
      const session = this.loaded.get(pageId);
      if (session !== undefined) this.deliver(session, batch);
    });
  }

  async rewriteFrontmatter(
    pageId: string,
    edit: (frontmatter: string) => string,
  ): Promise<void> {
    await this.withPage(pageId, (page) => this.save(page, edit));
  }

  async flush(pageId: string): Promise<void> {
    const session = this.loaded.get(pageId);
    if (session !== undefined)
      await this.run(session, (page) => this.save(page));
  }

  async gone(
    pageId: string,
    title: string,
    reason: "trashed" | "deleted",
    keptInTrash: boolean,
  ): Promise<void> {
    const session = this.loaded.get(pageId);
    if (session === undefined) return;
    this.forget(session);
    await session.queue;
    for (const subscriber of session.subscribers) {
      subscriber.send({
        v: 1,
        type: "page.gone",
        pageId,
        title,
        reason,
        keptInTrash,
      });
    }
    await session.page.discardLog();
  }

  async unsavedContent(pageId: string): Promise<string | null> {
    return this.withPage(pageId, (page) =>
      Promise.resolve(
        page.version === page.savedVersion
          ? null
          : writePage(page.source, page.doc),
      ),
    );
  }

  loadedIds(): string[] {
    return [...this.loaded.keys()];
  }

  syncPaths(): void {
    for (const [pageId, session] of this.loaded) {
      const path = this.context.filePathOf(pageId);
      if (path !== null) session.page.path = path;
    }
  }

  async closeAll(): Promise<void> {
    await Promise.all(
      [...this.loaded.values()].map((session) => this.close(session, true)),
    );
  }

  private async acquire(pageId: string): Promise<Session> {
    for (;;) {
      const session = await this.session(pageId);
      if (this.loaded.get(pageId) === session) return session;
    }
  }

  private session(pageId: string): Promise<Session> {
    const existing = this.sessions.get(pageId);
    if (existing !== undefined) return existing;
    const path = this.context.filePathOf(pageId);
    if (path === null) {
      return Promise.reject(new RequestError("not-found", "No such page"));
    }
    const loading = loadPage(this.context.files, pageId, path).then((page) => {
      page.applied = this.context.applied;
      const session: Session = {
        page,
        subscribers: new Set(),
        queue: Promise.resolve(),
        timers: [],
        users: 0,
        saveBy: null,
        snapshotBy: null,
        unreportedSince: null,
      };
      this.loaded.set(pageId, session);
      return session;
    });
    this.sessions.set(pageId, loading);
    loading.catch(() => this.sessions.delete(pageId));
    return loading;
  }

  private run<T>(
    session: Session,
    work: (page: LivePage) => Promise<T>,
  ): Promise<T> {
    const result = session.queue.then(() => work(session.page));
    session.queue = result.catch(() => undefined);
    return result;
  }

  private deliver(session: Session, batch: StepsBatch | null): void {
    if (batch === null) return;
    const { page } = session;
    for (const subscriber of session.subscribers) {
      subscriber.send({ v: 1, type: "page.steps", pageId: page.id, ...batch });
      if (page.conflictsChanged) subscriber.send(this.conflictsMessage(page));
    }
    this.schedule(session);
  }

  private conflictsMessage(page: LivePage): ServerMessage {
    return {
      v: 1,
      type: "page.conflicts",
      pageId: page.id,
      version: page.version,
      conflicts: page.conflicts,
    };
  }

  private schedule(session: Session): void {
    for (const timer of session.timers) clearTimeout(timer);
    const now = Date.now();
    session.saveBy ??= now + this.context.saveMaxWaitMs;
    session.snapshotBy ??= now + this.context.snapshotMaxWaitMs;
    const later = (
      delay: number,
      by: number,
      work: (page: LivePage) => Promise<void>,
    ) =>
      setTimeout(
        () => {
          this.run(session, work).catch(() => undefined);
        },
        Math.max(0, Math.min(delay, by - now)),
      ).unref();
    session.timers = [
      later(this.context.saveDelayMs, session.saveBy, (page) =>
        this.save(page),
      ),
      later(this.context.snapshotDelayMs, session.snapshotBy, (page) =>
        this.snapshot(page),
      ),
    ];
  }

  private async save(
    page: LivePage,
    editFrontmatter: ((frontmatter: string) => string) | null = null,
    closing = false,
  ): Promise<void> {
    const created = page.disk.hash === null;
    const session = this.loaded.get(page.id);
    const started = session?.unreportedSince ?? Date.now();
    const waited = Date.now() - started;
    const outcome = await savePage(
      this.context.files,
      page,
      editFrontmatter,
      closing ||
        session === undefined ||
        editFrontmatter !== null ||
        waited >= reportGraceMs,
    );
    if (session !== undefined) this.deliver(session, outcome.tookIn);
    if (session !== undefined && outcome.unreported) {
      session.unreportedSince = started;
      session.timers.push(
        setTimeout(
          () => {
            this.run(session, (live) => this.save(live)).catch(() => undefined);
          },
          Math.max(0, reportGraceMs - waited),
        ).unref(),
      );
      return;
    }
    if (session !== undefined) {
      session.unreportedSince = null;
      session.saveBy = null;
    }
    if (outcome.wrote) this.context.saved(page, created);
    this.context.settled(page);
  }

  async snapshotNow(
    pageId: string,
    by: string,
    turn: HistoryEntry["turn"] | null,
  ): Promise<void> {
    await this.withPage(pageId, async (page) => {
      await this.save(page);
      await this.snapshot(page, true, by, turn);
    });
  }

  private async snapshot(
    page: LivePage,
    always = false,
    by: string | null = null,
    turn: HistoryEntry["turn"] | null = null,
  ): Promise<void> {
    const session = this.loaded.get(page.id);
    if (session !== undefined) session.snapshotBy = null;
    if (page.version === 0 && !always) return;
    const entry = await this.context.history.snapshot(
      page.id,
      page.version,
      writePage(page.source, page.doc),
      by ?? page.lastEditor ?? serverUserId,
      turn,
    );
    if (entry !== null) {
      this.context.announce({
        v: 1,
        type: "history.added",
        pageId: page.id,
        entry,
      });
    }
  }

  private async close(session: Session, snapshot: boolean): Promise<void> {
    if (this.loaded.get(session.page.id) !== session) return;
    await this.run(session, async (page) => {
      await this.save(page, null, true);
      if (snapshot) await this.snapshot(page);
      if (session.subscribers.size === 0 && session.users === 0) {
        this.forget(session);
      }
    });
  }

  private forget(session: Session): void {
    for (const timer of session.timers) clearTimeout(timer);
    this.loaded.delete(session.page.id);
    this.sessions.delete(session.page.id);
  }
}
