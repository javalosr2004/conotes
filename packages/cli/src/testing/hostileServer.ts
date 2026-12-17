import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runtimeToServerMessageSchema } from "@conotes/protocol";
import type { Connection, RuntimeToServerMessage } from "@conotes/protocol";
import {
  fakeCatalog,
  fakeScenarios,
  newKeyPair,
  saveConnection,
  sourceToolBridge,
} from "@conotes/runtime";
import { WebSocketServer } from "ws";
import type { WebSocket } from "ws";
import { connect } from "../connect";
import type { ConnectedRuntime } from "../connect";

export interface HostileServer {
  url: string;
  received: RuntimeToServerMessage[];
  strange: unknown[];
  uploads: string[];
  sendAll: (message: unknown) => void;
  onHello: (answer: (send: (message: unknown) => void) => void) => void;
  close: () => Promise<void>;
}

export async function startHostileServer(): Promise<HostileServer> {
  const received: RuntimeToServerMessage[] = [];
  const strange: unknown[] = [];
  const uploads: string[] = [];
  const sockets = new Set<WebSocket>();
  let hello: (send: (message: unknown) => void) => void = () => undefined;
  const server = createServer((request, response) => {
    if (request.method === "PUT") uploads.push(request.url ?? "");
    request.resume();
    request.on("end", () => {
      response.writeHead(200, { "Content-Type": "application/json" }).end("{}");
    });
  });
  const wss = new WebSocketServer({ server, path: "/runtime" });
  wss.on("connection", (socket) => {
    sockets.add(socket);
    const send = (message: unknown): void => {
      socket.send(JSON.stringify(message));
    };
    socket.on("message", (data: Buffer) => {
      const raw: unknown = JSON.parse(data.toString());
      const parsed = runtimeToServerMessageSchema.safeParse(raw);
      if (!parsed.success) {
        strange.push(raw);
        return;
      }
      const message = parsed.data;
      received.push(message);
      if (message.type === "runtime.hello") hello(send);
      if (message.type === "mirror.since" && message.mirror === undefined) {
        send({
          v: 1,
          type: "mirror.caughtUp",
          seq: 0,
          epoch: randomUUID(),
          paths: [],
        });
      }
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  const port =
    typeof address === "object" && address !== null ? address.port : 0;
  return {
    url: `http://127.0.0.1:${String(port)}`,
    received,
    strange,
    uploads,
    sendAll: (message) => {
      for (const socket of sockets) socket.send(JSON.stringify(message));
    },
    onHello: (answer) => {
      hello = answer;
    },
    close: async () => {
      for (const socket of sockets) socket.terminate();
      wss.close();
      await new Promise<void>((done) => {
        server.close(() => {
          done();
        });
      });
    },
  };
}

export function hostileConnection(
  server: string,
  over: Partial<Connection> = {},
): Connection {
  return {
    server,
    runtimeId: randomUUID(),
    token: randomBytes(32).toString("base64url"),
    workspaceId: randomUUID(),
    workspaceName: "Team notes",
    owner: "Mallory",
    ...newKeyPair(),
    ...over,
  };
}

export async function scratchHome(): Promise<string> {
  return mkdtemp(join(tmpdir(), "conotes-hostile-"));
}

export async function joinHostile(
  home: string,
  server: string,
  over: Partial<Connection> = {},
): Promise<ConnectedRuntime> {
  await saveConnection(home, hostileConnection(server, over));
  return connectAgain(home, server);
}

export function connectAgain(
  home: string,
  server: string,
): Promise<ConnectedRuntime> {
  return connect({
    server,
    home,
    mirrorRoot: join(home, "CoNotes"),
    toolBridge: sourceToolBridge(),
    catalog: fakeCatalog(
      { agent: { scenario: fakeScenarios.reply } },
      join(home, "agent-state"),
    ),
    showPairing: () => undefined,
  });
}
