import type { ServerMessage } from "@conotes/protocol";
import { createStore } from "../state/store";
import type { Store } from "../state/store";
import { encodeOutgoing, parseIncoming } from "./messages";
import type { OutgoingMessage } from "./messages";

export type ConnectionStatus = "connecting" | "open" | "offline" | "ended";

export const accessEndedCode = 4003;

export interface SocketLike {
  send: (data: string) => void;
  close: () => void;
}

export interface SocketHandlers {
  open: () => void;
  close: (code: number) => void;
  message: (data: unknown) => void;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  private: boolean;
  filesRoot: string;
}

export interface SocketClient {
  clientId: string;
  status: Store<ConnectionStatus>;
  workspaces: Store<readonly WorkspaceSummary[] | null>;
  send: (message: OutgoingMessage) => void;
  isOpen: () => boolean;
  onMessage: (listener: (message: ServerMessage) => void) => () => void;
  onOpen: (listener: () => void) => () => void;
  leave: (go: () => void) => void;
  guardLeaving: (guard: (go: () => void) => void) => () => void;
  close: () => void;
}

export interface SocketOptions {
  url: string;
  clientId: string;
  createSocket: (url: string, handlers: SocketHandlers) => SocketLike;
  retryDelays: readonly number[];
  schedule: (run: () => void, delay: number) => () => void;
  onBadMessage: (data: unknown) => void;
}

function listenerSet<Args extends unknown[]>(): {
  add: (listener: (...args: Args) => void) => () => void;
  call: (...args: Args) => void;
} {
  const listeners = new Set<(...args: Args) => void>();
  return {
    add: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    call: (...args) => {
      for (const listener of [...listeners]) listener(...args);
    },
  };
}

export function connectSocket(options: SocketOptions): SocketClient {
  const status = createStore<ConnectionStatus>("connecting");
  const workspaces = createStore<readonly WorkspaceSummary[] | null>(null);
  const messageListeners = listenerSet<[ServerMessage]>();
  const openListeners = listenerSet<[]>();
  const outbox: OutgoingMessage[] = [];
  let socket: SocketLike | null = null;
  let attempt = 0;
  let cancelRetry: (() => void) | null = null;
  let closed = false;
  let guard: ((go: () => void) => void) | null = null;

  const open = (): void => {
    status.update(() => (attempt === 0 ? "connecting" : "offline"));
    const current = options.createSocket(options.url, {
      open: () => {
        if (socket !== current) return;
        attempt = 0;
        status.update(() => "open");
        openListeners.call();
        for (const message of outbox.splice(0)) {
          current.send(encodeOutgoing(message));
        }
      },
      message: (data) => {
        if (socket !== current) return;
        const message = typeof data === "string" ? parseIncoming(data) : null;
        if (message === null) {
          options.onBadMessage(data);
          return;
        }
        if (message.type === "workspaces.listed") {
          workspaces.update(() => message.workspaces);
        }
        messageListeners.call(message);
      },
      close: (code) => {
        if (socket !== current) return;
        socket = null;
        if (closed) return;
        if (code === accessEndedCode) {
          closed = true;
          status.update(() => "ended");
          return;
        }
        status.update(() => "offline");
        const delays = options.retryDelays;
        const delay = delays[Math.min(attempt, delays.length - 1)] ?? 1000;
        attempt += 1;
        cancelRetry = options.schedule(open, delay);
      },
    });
    socket = current;
  };

  open();

  return {
    clientId: options.clientId,
    status,
    workspaces,
    send: (message) => {
      if (socket !== null && status.get() === "open") {
        socket.send(encodeOutgoing(message));
      } else {
        outbox.push(message);
      }
    },
    isOpen: () => status.get() === "open",
    onMessage: messageListeners.add,
    onOpen: openListeners.add,
    leave: (go) => {
      if (guard === null) go();
      else guard(go);
    },
    guardLeaving: (next) => {
      guard = next;
      return () => {
        if (guard === next) guard = null;
      };
    },
    close: () => {
      closed = true;
      cancelRetry?.();
      socket?.close();
      socket = null;
    },
  };
}
