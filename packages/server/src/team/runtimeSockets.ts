import { mirrorUpdate, mirrorReport } from "@conotes/core";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import {
  runtimeToServerMessageSchema,
  secretTokenSchema,
  serverToRuntimeMessageSchema,
  userIdSchema,
} from "@conotes/protocol";
import { WebSocketServer } from "ws";
import type { WebSocket } from "ws";
import type { RuntimeConnection } from "../agents/runtimeInbox";
import { accessEnded } from "../socket/acceptSockets";
import { hashToken } from "../store/database";
import type { PairedRuntime } from "../store/pairedRuntimes";
import type { Store } from "../store/store";
import type { WorkspaceHost } from "../workspace/workspaceHost";

export interface RuntimeLinks {
  upgrade: (request: IncomingMessage, stream: Duplex, head: Buffer) => void;
  drop: (runtimeId: string) => void;
  reconnectAll: () => void;
  close: () => void;
}

const maxMessageBytes = 64 * 1024 * 1024;
const closeGraceMs = 1000;
const sendingBytes = 8 * 1024 * 1024;
const stalledBytes = 128 * 1024 * 1024;
const stalledMs = 30_000;
const drainPollMs = 20;

async function drained(socket: WebSocket): Promise<void> {
  const started = Date.now();
  while (
    socket.readyState === socket.OPEN &&
    socket.bufferedAmount > sendingBytes
  ) {
    if (Date.now() - started > stalledMs) {
      socket.terminate();
      return;
    }
    await sleep(drainPollMs);
  }
}

export function bearerOf(request: IncomingMessage): string | null {
  const header = request.headers.authorization ?? "";
  return /^Bearer ([\w-]{43})$/.exec(header)?.[1] ?? null;
}

export function computerHashOf(request: IncomingMessage): string | null {
  const proof = secretTokenSchema.safeParse(
    request.headers["x-conotes-computer"],
  );
  return proof.success ? hashToken(proof.data) : null;
}

export function mirrorHeaderOf(request: IncomingMessage): string | undefined {
  const header = request.headers["x-conotes-mirror"];
  return typeof header === "string" && userIdSchema.safeParse(header).success
    ? header
    : undefined;
}

function isMirrorOnly(request: IncomingMessage): boolean {
  return request.headers["x-conotes-mirror-only"] === "1";
}

function closeSoon(socket: WebSocket, code: number, reason: string): void {
  socket.close(code, reason);
  setTimeout(() => {
    socket.terminate();
  }, closeGraceMs).unref();
}

export function pairedRuntimeOf(
  store: Store,
  request: IncomingMessage,
): PairedRuntime | null {
  const token = bearerOf(request);
  return token === null ? null : store.runtimes.byToken(token);
}

export function runtimeLinks(
  store: Store,
  open: (workspaceId: string) => Promise<WorkspaceHost>,
  dropPages: (id: string) => void,
): RuntimeLinks {
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: maxMessageBytes,
  });
  const byRuntime = new Map<string, Set<WebSocket>>();
  const remoteHeader = (): string =>
    `X-Conotes-Remote: ${store.rules.current().remoteAgents ? "on" : "off"}`;
  sockets.on("headers", (headers) => {
    headers.push(remoteHeader());
  });

  const connect = (
    socket: WebSocket,
    paired: PairedRuntime,
    request: IncomingMessage,
  ): void => {
    const mirrorOnly = isMirrorOnly(request);
    const links = byRuntime.get(paired.id) ?? new Set();
    links.add(socket);
    byRuntime.set(paired.id, links);
    const owner = store.accounts.user(paired.ownerId);
    const connection: Promise<RuntimeConnection> = open(
      paired.workspaceId,
    ).then((host) =>
      host.computers.attach(
        { userId: paired.ownerId, name: owner?.name ?? "Someone" },
        {
          mirrorOnly,
          send: (message) => {
            const outgoing = mirrorOnly ? mirrorUpdate(message) : message;
            if (outgoing === null) return;
            const checked = serverToRuntimeMessageSchema.safeParse(outgoing);
            if (!checked.success) {
              console.error("Refused to send a malformed message");
              return;
            }
            if (socket.bufferedAmount > stalledBytes) socket.terminate();
            if (socket.readyState === socket.OPEN) {
              socket.send(JSON.stringify(checked.data));
            }
          },
          drained: () => drained(socket),
        },
        true,
      ),
    );
    let queue: Promise<void> = Promise.resolve();
    const inOrder = (work: () => Promise<void>): void => {
      queue = queue.then(work).catch((error: unknown) => {
        console.error("Could not handle a computer's message", error);
      });
    };
    socket.on("message", (data) => {
      if (!Buffer.isBuffer(data)) return;
      inOrder(async () => {
        if (pairedRuntimeOf(store, request) === null) {
          socket.terminate();
          return;
        }
        const parsed = runtimeToServerMessageSchema.safeParse(
          JSON.parse(data.toString()),
        );
        if (!parsed.success) return;
        const message = parsed.data;
        if (mirrorOnly && !mirrorReport(message)) return;
        if (
          message.type === "runtime.hello" &&
          (message.runtimeId !== paired.id ||
            message.publicKey !== paired.publicKey)
        ) {
          socket.close(1008, "That is not this computer");
          return;
        }
        if (
          (message.type === "runtime.hello" ||
            message.type === "runtime.status") &&
          store.runtimes.get(paired.id)?.shared !== message.status.shared
        ) {
          store.runtimes.setShared(paired.id, message.status.shared);
        }
        await (await connection).receive(message);
      });
    });
    socket.on("close", () => {
      links.delete(socket);
      if (links.size === 0) byRuntime.delete(paired.id);
      inOrder(async () => {
        await (await connection).detach();
      });
    });
  };

  const mayConnect = (request: IncomingMessage): boolean =>
    isMirrorOnly(request) || store.rules.current().remoteAgents;

  const drop = (runtimeId: string): void => {
    dropPages(runtimeId);
    for (const socket of byRuntime.get(runtimeId) ?? []) {
      closeSoon(socket, accessEnded, "This computer was removed");
    }
  };

  return {
    upgrade: (request, stream, head) => {
      const paired = pairedRuntimeOf(store, request);
      if (paired === null) {
        stream.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
        return;
      }
      if (!mayConnect(request)) {
        stream.end(
          `HTTP/1.1 403 Forbidden\r\n${remoteHeader()}\r\nConnection: close\r\n\r\n`,
        );
        return;
      }
      const computerHash = computerHashOf(request);
      if (computerHash !== null) {
        store.runtimes.recognise(paired.id, computerHash);
      }
      sockets.handleUpgrade(request, stream, head, (socket) => {
        connect(socket, paired, request);
      });
    },
    drop,
    reconnectAll: () => {
      for (const socket of sockets.clients)
        closeSoon(socket, 1012, "Reconnect");
    },
    close: () => {
      for (const socket of sockets.clients) socket.terminate();
      sockets.close();
    },
  };
}
