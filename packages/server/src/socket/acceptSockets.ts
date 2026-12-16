import type { IncomingMessage, Server } from "node:http";
import {
  clientMessageSchema,
  protocolVersion,
  serverMessageSchema,
} from "@conotes/protocol";
import type { ClientMessage, ServerMessage } from "@conotes/protocol";
import { WebSocketServer } from "ws";
import type { WebSocket } from "ws";
import { RequestError } from "../workspace/requestError";
import type { Listener, WorkspaceHost } from "../workspace/workspaceHost";

export interface Person {
  userId: string;
  name: string;
}

const maxMessageBytes = 8 * 1024 * 1024;

function decode(data: unknown): ClientMessage {
  let json: unknown;
  try {
    json = JSON.parse(String(data));
  } catch {
    throw new RequestError("bad-message", "Messages are JSON");
  }
  const result = clientMessageSchema.safeParse(json);
  if (result.success) return result.data;
  const version: unknown =
    typeof json === "object" && json !== null && "v" in json ? json.v : null;
  if (version !== protocolVersion) {
    throw new RequestError(
      "unsupported-version",
      `Use protocol ${protocolVersion}`,
    );
  }
  throw new RequestError("bad-message", result.error.message);
}

function idOf(request: ClientMessage): { id?: string } {
  if ("requestId" in request) return { id: request.requestId };
  if ("questionId" in request) return { id: request.questionId };
  if ("commentId" in request) return { id: request.commentId };
  if ("turnId" in request) return { id: request.turnId };
  if ("threadId" in request) return { id: request.threadId };
  if ("chatId" in request) return { id: request.chatId };
  return {};
}

function connect(
  socket: WebSocket,
  person: Person,
  workspaces: ReadonlyMap<string, WorkspaceHost>,
): void {
  const send = (message: ServerMessage): void => {
    if (socket.readyState !== socket.OPEN) return;
    const checked = serverMessageSchema.safeParse(message);
    if (!checked.success) {
      console.error("Refused to send a malformed message", checked.error);
      return;
    }
    socket.send(JSON.stringify(checked.data));
  };
  let joined: { host: WorkspaceHost; listener: Listener } | null = null;
  let queue: Promise<void> = Promise.resolve();

  const handle = async (message: ClientMessage): Promise<void> => {
    if (message.type !== "workspace.join") {
      if (joined === null)
        throw new RequestError("bad-message", "Join a workspace first");
      await joined.host.handle(joined.listener, message);
      return;
    }
    const host = workspaces.get(message.workspaceId);
    if (host === undefined)
      throw new RequestError("not-found", "No such workspace");
    if (joined !== null) await joined.host.leave(joined.listener);
    joined = null;
    const listener: Listener = {
      ...person,
      clientId: message.clientId,
      send,
      close: () => {
        socket.close(4001, "This tab id joined again elsewhere");
      },
    };
    await host.join(listener);
    joined = { host, listener };
  };

  socket.on("message", (data) => {
    let request: ClientMessage | null = null;
    queue = queue
      .then(() => {
        request = decode(data);
        return handle(request);
      })
      .catch((error: unknown) => {
        const about =
          request === null
            ? {}
            : {
                request: request.type,
                ...("pageId" in request ? { pageId: request.pageId } : {}),
                ...idOf(request),
              };
        if (error instanceof RequestError) {
          send({
            v: 1,
            type: "error",
            code: error.code,
            message: error.message,
            ...about,
          });
          return;
        }
        console.error(error);
        send({
          v: 1,
          type: "error",
          code: "server-error",
          message: "Something went wrong",
          ...about,
        });
      });
  });
  socket.on("close", () => {
    queue = queue
      .then(async () => {
        if (joined !== null) await joined.host.leave(joined.listener);
        joined = null;
      })
      .catch((error: unknown) => {
        console.error("Could not close a page after its tab left", error);
      });
  });
  send({
    v: 1,
    type: "workspaces.listed",
    workspaces: [...workspaces.values()].map(({ id, name }) => ({
      id,
      name,
      private: true,
    })),
  });
}

export function acceptSockets(
  server: Server,
  workspaces: ReadonlyMap<string, WorkspaceHost>,
  identify: (request: IncomingMessage) => Person | null,
): WebSocketServer {
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: maxMessageBytes,
  });
  server.on("upgrade", (request, stream, head) => {
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    const person = pathname === "/socket" ? identify(request) : null;
    if (person === null) {
      stream.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      return;
    }
    sockets.handleUpgrade(request, stream, head, (socket) => {
      connect(socket, person, workspaces);
    });
  });
  return sockets;
}
