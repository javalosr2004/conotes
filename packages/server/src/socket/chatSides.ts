import type {
  ChatSummary,
  ClientMessage,
  JobView,
  RuntimeSummary,
  ServerMessage,
} from "@conotes/protocol";
import { RequestError } from "../workspace/requestError";
import { pageRequest } from "./teamPages";

type Side = "team" | "local";
type Inbox = Extract<ServerMessage, { type: "inbox.changed" }>;

class Listing<Item extends { id: string }> {
  private readonly sides = {
    local: new Map<string, Item>(),
    team: new Map<string, Item>(),
  };

  list(side: Side, items: readonly Item[]): Item[] {
    this.sides[side] = new Map(items.map((item) => [item.id, item]));
    return this.all();
  }

  set(side: Side, item: Item): boolean {
    if (side === "team" && this.sides.local.has(item.id)) return false;
    this.sides[side].set(item.id, item);
    return true;
  }

  remove(side: Side, id: string): boolean {
    return this.sides[side].delete(id);
  }

  of(id: string): Side {
    return !this.sides.local.has(id) && this.sides.team.has(id)
      ? "team"
      : "local";
  }

  private all(): Item[] {
    return [...new Map([...this.sides.team, ...this.sides.local]).values()];
  }
}

export class ChatSides {
  private readonly chats = new Listing<ChatSummary>();
  private readonly runtimes = new Listing<RuntimeSummary>();
  private readonly jobs = new Listing<JobView>();
  private readonly created = new Map<string, Side>();
  private readonly inboxes: Partial<Record<Side, Inbox>> = {};

  constructor(
    private readonly remote: boolean,
    private readonly send: (message: ServerMessage) => void,
  ) {}

  receive(message: ServerMessage, side: Side): void {
    const shown = this.shown(message, side);
    if (shown !== null) this.send(shown);
  }

  private shown(message: ServerMessage, side: Side): ServerMessage | null {
    if (message.type === "chats.listed")
      return { ...message, chats: this.chats.list(side, message.chats) };
    if (message.type === "chat.changed")
      return this.chats.set(side, message.chat) ? message : null;
    if (message.type === "chat.removed") {
      this.created.delete(message.chatId);
      return this.chats.remove(side, message.chatId) ? message : null;
    }
    if ("chatId" in message)
      return this.chatSide(message.chatId) === side ? message : null;
    if (message.type === "jobs.listed")
      return { ...message, jobs: this.jobs.list(side, message.jobs) };
    if (message.type === "job.changed")
      return this.jobs.set(side, message.job) ? message : null;
    if (message.type === "job.removed")
      return this.jobs.remove(side, message.jobId) ? message : null;
    if (message.type === "runtimes.listed") {
      const runtimes = message.runtimes.map((item) => this.placed(item, side));
      return { ...message, runtimes: this.runtimes.list(side, runtimes) };
    }
    if (message.type === "runtime.changed") {
      const runtime = this.placed(message.runtime, side);
      return this.runtimes.set(side, runtime) ? { ...message, runtime } : null;
    }
    if (message.type === "inbox.changed") {
      this.inboxes[side] = message;
      return this.inbox();
    }
    return message;
  }

  sideOf(message: ClientMessage): Side {
    if (message.type === "chat.create") {
      const side = this.runtimes.of(message.agent.runtimeId);
      this.created.set(message.chatId, side);
      return side;
    }
    if (message.type === "job.create")
      return this.runtimes.of(message.agent.runtimeId);
    if (
      message.type === "chat.setAgent" &&
      this.runtimes.of(message.agent.runtimeId) !==
        this.chatSide(message.chatId)
    )
      throw new RequestError("forbidden", "Start a new chat to use that agent");
    if ("chatId" in message) return this.chatSide(message.chatId);
    if ("jobId" in message) return this.jobs.of(message.jobId);
    if (message.type === "places.show" || message.type === "runtime.configure")
      return this.runtimes.of(message.runtimeId);
    if (message.type === "seen.mark" && message.target.kind === "chat")
      return this.chatSide(message.target.chatId);
    if (
      (message.type === "comment.create" || message.type === "comment.reply") &&
      message.toAgent !== null
    )
      return "chatId" in message.toAgent
        ? this.chatSide(message.toAgent.chatId)
        : this.runtimes.of(message.toAgent.agent.runtimeId);
    return pageRequest(message, true) ? "team" : "local";
  }

  private chatSide(chatId: string): Side {
    const known = this.chats.of(chatId);
    return known === "team" ? known : (this.created.get(chatId) ?? "local");
  }

  private placed(runtime: RuntimeSummary, side: Side): RuntimeSummary {
    return this.remote && side === "local"
      ? { ...runtime, onlyHere: true }
      : runtime;
  }

  private inbox(): Inbox {
    const { team, local } = this.inboxes;
    return {
      v: 1,
      type: "inbox.changed",
      pages: team?.pages ?? [],
      chats: [
        ...(team?.chats ?? []).filter((id) => this.chatSide(id) === "team"),
        ...(local?.chats ?? []),
      ],
      items: [
        ...(team?.items ?? []),
        ...(local?.items ?? []).filter(({ item }) => "chatId" in item),
      ].toSorted((a, b) => b.item.at.localeCompare(a.item.at)),
    };
  }
}
