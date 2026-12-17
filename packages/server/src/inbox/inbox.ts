import type {
  InboxFile,
  InboxItem,
  Notice,
  Person,
  SeenTarget,
  ServerMessage,
} from "@conotes/protocol";
import { now } from "../chats/chatBook";
import type { ChatBook } from "../chats/chatBook";
import type { StateFiles } from "../disk/stateFiles";
import type { Subscriber } from "../sync/livePages";
import { RequestError } from "../workspace/requestError";
import { readInbox, writeInbox } from "./inboxFiles";
import { latestComments } from "./latestComments";

const noticesKept = 100;
const noticesShown = 40;

export interface InboxContext {
  state: StateFiles;
  chats: ChatBook;
  tabs: () => Iterable<Subscriber>;
  people: () => Person[];
  mayOpen: (userId: string, pageId: string) => boolean;
  pageExists: (pageId: string) => boolean;
  readsAll: (userId: string) => boolean;
  nameOf: (userId: string) => string;
}

type Listed = Extract<ServerMessage, { type: "inbox.changed" }>;

function keyOf(target: SeenTarget): string {
  return target.kind === "chat"
    ? `chat:${target.chatId}`
    : `page:${target.pageId}`;
}

export class Inbox {
  private readonly files = new Map<string, Promise<InboxFile>>();
  private latest = new Map<string, { at: string; by: string | null }>();
  private queue: Promise<unknown> = Promise.resolve();

  private listed = "";

  constructor(private readonly context: InboxContext) {}

  async load(): Promise<void> {
    this.latest = await latestComments(this.context.state);
  }

  joined(listener: Subscriber): Promise<void> {
    const people = this.people();
    const listed = JSON.stringify(people);
    const told = new Set([
      listener,
      ...(listed === this.listed ? [] : this.context.tabs()),
    ]);
    this.listed = listed;
    for (const tab of told) {
      tab.send({ v: 1, type: "people.listed", people: this.peopleFor(tab) });
    }
    return this.sendSoon(listener.userId);
  }

  private peopleFor(tab: Subscriber): Person[] {
    if (this.context.readsAll(tab.userId)) return this.people();
    return [{ userId: tab.userId, name: this.context.nameOf(tab.userId) }];
  }

  people(): Person[] {
    return this.context.people();
  }

  isPerson(userId: string): boolean {
    return this.people().some((person) => person.userId === userId);
  }

  seen(userId: string, target: SeenTarget): Promise<void> {
    if (target.kind === "chat") {
      this.context.chats.ownedBy(target.chatId, userId);
    } else if (!this.context.pageExists(target.pageId)) {
      throw new RequestError("not-found", "No such page");
    }
    return this.change(userId, (file) => {
      file.seen[keyOf(target)] = now();
    });
  }

  notify(userId: string, notice: Notice): Promise<void> {
    if (
      !this.isPerson(userId) ||
      !this.context.mayOpen(userId, notice.pageId)
    ) {
      return Promise.resolve();
    }
    return this.change(userId, (file) => {
      if (file.notices.some((known) => known.id === notice.id)) return;
      file.notices = [notice, ...file.notices].slice(0, noticesKept);
    });
  }

  commented(pageId: string, at: string, by: string | null): void {
    this.latest.set(pageId, { at, by });
    const people = new Set<string>();
    for (const tab of this.context.tabs()) people.add(tab.userId);
    for (const userId of people) {
      if (userId !== by) void this.sendSoon(userId);
    }
  }

  changed(userId: string): void {
    void this.sendSoon(userId);
  }

  async idle(): Promise<void> {
    await this.queue.catch(() => undefined);
  }

  private change(
    userId: string,
    edit: (file: InboxFile) => void,
  ): Promise<void> {
    const result = this.queue.then(async () => {
      const file = await this.file(userId);
      const before = JSON.stringify(file);
      edit(file);
      file.seen = this.stillThere(file.seen);
      if (JSON.stringify(file) !== before) {
        await writeInbox(this.context.state, userId, file);
      }
      await this.send(userId);
    });
    this.queue = result.catch(() => undefined);
    return result;
  }

  private stillThere(seen: InboxFile["seen"]): InboxFile["seen"] {
    return Object.fromEntries(
      Object.entries(seen).filter(([key]) =>
        key.startsWith("page:")
          ? this.context.pageExists(key.slice("page:".length))
          : this.context.chats.has(key.slice("chat:".length)),
      ),
    );
  }

  private sendSoon(userId: string): Promise<void> {
    const sent = this.queue
      .then(() => this.send(userId))
      .catch((error: unknown) => {
        console.error("Could not update an inbox", error);
      });
    this.queue = sent;
    return sent;
  }

  private file(userId: string): Promise<InboxFile> {
    const known = this.files.get(userId);
    if (known !== undefined) return known;
    const reading = readInbox(this.context.state, userId, now());
    this.files.set(userId, reading);
    reading.catch(() => this.files.delete(userId));
    return reading;
  }

  private async send(userId: string): Promise<void> {
    const file = await this.file(userId);
    const tabs = [...this.context.tabs()].filter(
      (tab) => tab.userId === userId,
    );
    if (tabs.length === 0) return;
    const message = this.listFor(userId, file);
    for (const tab of tabs) tab.send(message);
  }

  private listFor(userId: string, file: InboxFile): Listed {
    const seenAt = (key: string): string => file.seen[key] ?? file.since;
    const items: Listed["items"] = [];
    const chats: string[] = [];
    for (const chat of this.context.chats.inboxOf(userId)) {
      if (chat.asking !== null) {
        items.push({
          unread: true,
          item: {
            kind: "asking",
            id: `asking:${chat.chatId}`,
            at: chat.asking.at,
            chatId: chat.chatId,
            title: chat.title,
            text: chat.asking.text.slice(0, 500),
          },
        });
      }
      const ended = chat.ended;
      if (ended === null || ended.at <= seenAt(`chat:${chat.chatId}`)) continue;
      chats.push(chat.chatId);
      if (ended.job === null) continue;
      const item: InboxItem = {
        kind: "job",
        id: `job:${chat.chatId}:${ended.at}`,
        at: ended.at,
        chatId: chat.chatId,
        title: chat.title,
        job: ended.job,
        failed: ended.failed,
      };
      items.push({ unread: true, item });
    }
    const pages = new Set<string>();
    const notices = file.notices
      .filter((notice) => this.context.mayOpen(userId, notice.pageId))
      .slice(0, noticesShown);
    for (const notice of notices) {
      const unread = notice.at > seenAt(`page:${notice.pageId}`);
      if (unread) pages.add(notice.pageId);
      items.push({ unread, item: notice });
    }
    for (const [pageId, latest] of this.latest) {
      if (
        latest.by !== userId &&
        latest.at > seenAt(`page:${pageId}`) &&
        this.context.mayOpen(userId, pageId)
      ) {
        pages.add(pageId);
      }
    }
    const rank = (entry: Listed["items"][number]): number =>
      entry.item.kind === "asking" ? 0 : 1;
    items.sort(
      (a, b) => rank(a) - rank(b) || b.item.at.localeCompare(a.item.at),
    );
    return { v: 1, type: "inbox.changed", items, chats, pages: [...pages] };
  }
}
