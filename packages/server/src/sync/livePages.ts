import { writePage } from "@conotes/core";
import type { ServerMessage, StepJson } from "@conotes/protocol";
import type { Node } from "prosemirror-model";
import type { PageHistory } from "../history/pageHistory";
import { RequestError } from "../workspace/requestError";
import { parseSteps } from "./livePage";
import type { StepsBatch, LivePage } from "./livePage";
import { loadPage, savePage, serverUserId, takeInFile } from "./pageFiles";
import type { PageFilesContext } from "./pageFiles";
import { sha256 } from "../disk/files";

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
}

export interface LivePagesContext {
  files: PageFilesContext;
  history: PageHistory;
  filePathOf: (pageId: string) => string | null;
  announce: (message: ServerMessage) => void;
  saved: (page: LivePage, created: boolean) => void;
  saveDelayMs: number;
  snapshotDelayMs: number;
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
  private readonly seenHashes = new Map<string, string[]>();

  constructor(private readonly context: LivePagesContext) {}

  liveDoc(pageId: string): Node | null {
    return this.loaded.get(pageId)?.page.doc ?? null;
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
      throw new RequestError("bad-message", "Subscribe to the page first");
    }
    await this.run(session, async (page) => {
      if (version < page.version) return;
      if (version > page.version) {
        throw new RequestError("bad-message", "That version is in the future");
      }
      const batch = await page.applySteps(
        version,
        subscriber.clientId,
        subscriber.userId,
        parseSteps(steps),
      );
      this.deliver(session, batch);
    });
  }

  async takeIn(
    pageId: string,
    content: string,
    baseVersion: number | null,
    userId: string,
  ): Promise<boolean> {
    const session = this.loaded.get(pageId);
    if (session === undefined) return false;
    await this.run(session, async (page) => {
      if (page.hasSeen(sha256(content))) return;
      const base = page.writtenDoc(baseVersion);
      this.deliver(session, await takeInFile(page, content, base, userId));
    });
    return true;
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
      const batch = await page.applyDoc(doc, serverUserId, userId);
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
      const batch = await page.applySteps(
        page.version,
        serverUserId,
        serverUserId,
        list,
      );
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

  async drop(pageId: string, discardLog: boolean): Promise<void> {
    const session = this.loaded.get(pageId);
    if (session === undefined) return;
    this.forget(session);
    await session.queue;
    if (discardLog) await session.page.discardLog();
  }

  syncPaths(): string[] {
    const gone: string[] = [];
    for (const [pageId, session] of this.loaded) {
      const path = this.context.filePathOf(pageId);
      if (path === null) gone.push(pageId);
      else session.page.path = path;
    }
    return gone;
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
    const seen = this.seenHashes.get(pageId) ?? [];
    this.seenHashes.set(pageId, seen);
    const loading = loadPage(this.context.files, pageId, path, seen).then(
      (page) => {
        const session: Session = {
          page,
          subscribers: new Set(),
          queue: Promise.resolve(),
          timers: [],
          users: 0,
        };
        this.loaded.set(pageId, session);
        return session;
      },
    );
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
    const later = (delay: number, work: (page: LivePage) => Promise<void>) =>
      setTimeout(() => {
        this.run(session, work).catch(() => undefined);
      }, delay).unref();
    session.timers = [
      later(this.context.saveDelayMs, (page) => this.save(page)),
      later(this.context.snapshotDelayMs, (page) => this.snapshot(page)),
    ];
  }

  private async save(
    page: LivePage,
    editFrontmatter: ((frontmatter: string) => string) | null = null,
  ): Promise<void> {
    const created = page.disk.hash === null;
    const outcome = await savePage(this.context.files, page, editFrontmatter);
    const session = this.loaded.get(page.id);
    if (session !== undefined) this.deliver(session, outcome.tookIn);
    if (outcome.wrote) this.context.saved(page, created);
  }

  private async snapshot(page: LivePage, always = false): Promise<void> {
    if (page.version === 0 && !always) return;
    const entry = await this.context.history.snapshot(
      page.id,
      page.version,
      writePage(page.source, page.doc),
      page.lastEditor ?? serverUserId,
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
      await this.save(page);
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
