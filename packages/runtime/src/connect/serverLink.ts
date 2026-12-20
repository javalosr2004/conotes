import {
  runtimeToServerMessageSchema,
  serverToRuntimeMessageSchema,
} from "@conotes/protocol";
import type {
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import { WebSocket } from "ws";

export type RemoteRule = "on" | "off" | "unknown";
export type LinkEnd = "revoked" | "closed" | "remote-off";

export interface ServerLinkOptions {
  server: string;
  token: string;
  computer: Record<string, string>;
  opened: () => void;
  dropped?: () => void;
  receive: (message: ServerToRuntimeMessage) => void;
  remote?: (remote: RemoteRule) => void;
  ended: (reason: LinkEnd) => void;
  retryMs?: number;
}

export interface ServerLink {
  send: (message: RuntimeToServerMessage) => void;
  close: () => void;
}

const remoteHeader = "x-conotes-remote";
const revokedCode = 4003;
const maxRetryMs = 10_000;
const heartbeatMs = 10_000;
const maxMessageBytes = 128 * 1024 * 1024;

function watchConnection(socket: WebSocket): void {
  let waiting = false;
  socket.on("pong", () => {
    waiting = false;
  });
  const heartbeat = setInterval(() => {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (waiting) {
      socket.terminate();
      return;
    }
    waiting = true;
    socket.ping();
  }, heartbeatMs);
  socket.once("close", () => {
    clearInterval(heartbeat);
  });
}

export function linkToServer(options: ServerLinkOptions): ServerLink {
  const url = `${options.server.replace(/^http/, "ws")}/runtime`;
  const firstRetryMs = options.retryMs ?? 500;
  let retryMs = firstRetryMs;
  let socket: WebSocket | null = null;
  let closed = false;
  let timer: NodeJS.Timeout | null = null;

  const end = (reason: LinkEnd): void => {
    if (closed) return;
    closed = true;
    if (timer !== null) clearTimeout(timer);
    socket?.close();
    options.ended(reason);
  };

  const open = (): void => {
    const current = new WebSocket(url, {
      headers: {
        Authorization: `Bearer ${options.token}`,
        ...options.computer,
      },
      handshakeTimeout: 15_000,
      maxPayload: maxMessageBytes,
    });
    socket = current;
    current.on("upgrade", (response) => {
      const rule = response.headers[remoteHeader];
      options.remote?.(rule === "on" || rule === "off" ? rule : "unknown");
    });
    current.on("open", () => {
      retryMs = firstRetryMs;
      watchConnection(current);
      options.opened();
    });
    current.on("message", (data) => {
      if (closed || !Buffer.isBuffer(data)) return;
      const parsed = serverToRuntimeMessageSchema.safeParse(
        JSON.parse(data.toString()),
      );
      if (parsed.success) options.receive(parsed.data);
    });
    current.on("unexpected-response", (_request, response) => {
      if (response.statusCode === 401) end("revoked");
      else if (response.headers[remoteHeader] === "off") end("remote-off");
      else current.terminate();
    });
    current.on("error", () => undefined);
    current.on("close", (code) => {
      if (socket !== current) return;
      socket = null;
      options.dropped?.();
      if (code === revokedCode) {
        end("revoked");
        return;
      }
      if (closed) return;
      timer = setTimeout(open, retryMs);
      retryMs = Math.min(retryMs * 2, maxRetryMs);
    });
  };
  open();

  return {
    send: (message) => {
      if (socket?.readyState !== WebSocket.OPEN) return;
      socket.send(JSON.stringify(runtimeToServerMessageSchema.parse(message)));
    },
    close: () => {
      end("closed");
    },
  };
}
