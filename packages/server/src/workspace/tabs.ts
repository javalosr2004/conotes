import type { TeamEdits } from "../agents/teamEdits";
import type { ClientMessage, ServerMessage } from "@conotes/protocol";
import type { Access } from "@conotes/core";
import type { WorkspaceAccess } from "../access/workspaceAccess";
import type { Subscriber } from "../sync/livePages";
import type { Clock } from "../jobs/clock";
import type { PairedComputer, Person } from "../agents/runtimes";
import type { Plugins } from "../plugins/plugins";
import { RequestError } from "./requestError";

export interface Listener extends Subscriber {
  name: string;
  close?: () => void;
}

export type AccessRequest = Extract<
  ClientMessage,
  {
    type:
      | "access.list"
      | "member.add"
      | "member.setRole"
      | "member.remove"
      | "invitation.create"
      | "invitation.revoke"
      | "link.create"
      | "link.revoke"
      | "grant.set";
  }
>;

export type RuntimeRequest = Extract<ClientMessage, { type: "runtime.forget" }>;

export interface HostOptions {
  teamEdits?: TeamEdits | undefined;
  stateHome?: string;
  saveDelayMs?: number;
  snapshotDelayMs?: number;
  saveMaxWaitMs?: number;
  snapshotMaxWaitMs?: number;
  missingGraceMs?: number;
  clock?: Clock;
  plugins?: Plugins;
  nameOf?: (userId: string) => string | null;
  people?: () => { userId: string; name: string }[];
  accessOf?: (userId: string) => Access;
  identity?: { id: string; name: string };
  computers?: readonly { runtime: PairedComputer; owner: Person }[];
  accessRequests?: (
    listener: Listener,
    message: AccessRequest,
  ) => Promise<void>;
  runtimeRequests?: (
    listener: Listener,
    message: RuntimeRequest,
  ) => Promise<void>;
}

export class Tabs {
  private readonly open = new Map<Listener, Set<string>>();
  private readonly handling = new Set<Promise<void>>();
  private ended = false;

  constructor(private readonly access: WorkspaceAccess) {}

  all(): IterableIterator<Listener> {
    return this.open.keys();
  }

  ofUser(userId: string): Listener[] {
    return [...this.open.keys()].filter((tab) => tab.userId === userId);
  }

  async end(): Promise<Listener[]> {
    this.ended = true;
    await Promise.allSettled(this.handling);
    return [...this.open.keys()];
  }

  async during(
    listener: Listener,
    message: ClientMessage,
    answer: () => Promise<void>,
  ): Promise<void> {
    try {
      this.check(listener, message);
      const answering = answer();
      this.handling.add(answering);
      try {
        await answering;
      } finally {
        this.handling.delete(answering);
      }
    } catch (error) {
      if (message.type !== "storage.request") throw error;
      listener.send({
        v: 1,
        type: "storage.result",
        id: message.id,
        result: {
          error:
            error instanceof RequestError
              ? error.message
              : "Could not open or save this app’s data file.",
        },
      });
    }
  }

  private check(listener: Listener, message: ClientMessage): void {
    this.access.check(listener.userId, message);
    if (this.ended || !this.open.has(listener)) {
      throw new RequestError("not-found", "This workspace is closed");
    }
  }

  add(listener: Listener): void {
    if (this.ended) {
      throw new RequestError("not-found", "This workspace is closed");
    }
    this.open.set(listener, new Set());
  }

  remove(listener: Listener): Set<string> {
    const pageIds = this.open.get(listener) ?? new Set();
    this.open.delete(listener);
    return pageIds;
  }

  pagesOf(listener: Listener): Set<string> | undefined {
    return this.open.get(listener);
  }

  sendAccess(listener: Listener): void {
    const access = this.access.of(listener.userId);
    listener.send({
      v: 1,
      type: "myAccess.changed",
      role: access.role,
      pages: [...access.pages],
    });
  }

  accessChanged(userId: string): void {
    for (const listener of this.ofUser(userId)) this.sendAccess(listener);
  }

  sendTo(listener: Listener, message: ServerMessage): void {
    const visible = this.access.visibleTo(listener.userId, message);
    if (visible !== null) listener.send(visible);
  }

  broadcast(message: ServerMessage): void {
    for (const listener of this.open.keys()) {
      try {
        this.sendTo(listener, message);
      } catch (error) {
        console.error("Could not send to one tab", error);
      }
    }
  }
}
