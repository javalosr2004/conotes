import type { ClientMessage, ServerMessage } from "@conotes/protocol";
import type { Access } from "@conotes/core";
import type { WorkspaceAccess } from "../access/workspaceAccess";
import type { Subscriber } from "../sync/livePages";
import { RequestError } from "./requestError";

const maxPagesPerTab = 32;

export interface Listener extends Subscriber {
  name: string;
  close?: () => void;
}

export type AccessRequest = Extract<
  ClientMessage,
  {
    type:
      | "access.list"
      | "member.setRole"
      | "member.remove"
      | "invitation.create"
      | "invitation.revoke"
      | "link.create"
      | "link.revoke"
      | "grant.set";
  }
>;

export type RuntimeRequest = Extract<
  ClientMessage,
  { type: "runtime.share" | "runtime.forget" }
>;

export interface HostOptions {
  saveDelayMs?: number;
  snapshotDelayMs?: number;
  saveMaxWaitMs?: number;
  snapshotMaxWaitMs?: number;
  missingGraceMs?: number;
  accessOf?: (userId: string) => Access;
  identity?: { id: string; name: string };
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

  constructor(private readonly access: WorkspaceAccess) {}

  all(): IterableIterator<Listener> {
    return this.open.keys();
  }

  ofUser(userId: string): Listener[] {
    return [...this.open.keys()].filter((tab) => tab.userId === userId);
  }

  add(listener: Listener): void {
    this.open.set(listener, new Set());
  }

  remove(listener: Listener): Set<string> {
    const pageIds = this.open.get(listener) ?? new Set();
    this.open.delete(listener);
    return pageIds;
  }

  addPage(listener: Listener, pageId: string): void {
    const open = this.open.get(listener);
    if (open === undefined || open.has(pageId)) return;
    if (open.size >= maxPagesPerTab) {
      throw new RequestError("too-large", "This tab has too many pages open");
    }
    open.add(pageId);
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
