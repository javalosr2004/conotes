import { ChatSides } from "./chatSides";
import { ComputerChats } from "./computerChats";
import { pageContent } from "./pageContent";
import { openPages, localReplies, pageRequest, pageReply } from "./teamPages";
import type { PageServer } from "./teamPages";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import {
  clientMessageSchema,
  pageIdSchema,
  protocolVersion,
  serverMessageSchema,
} from "@conotes/protocol";
import type { ClientMessage, ServerMessage } from "@conotes/protocol";
import { WebSocketServer } from "ws";
import type { WebSocket } from "ws";
import { RequestError } from "../workspace/requestError";
import type { Listener, WorkspaceHost } from "../workspace/workspaceHost";

export interface SocketPerson {
  userId: string;
  name: string;
  session: string;
  paired?: {
    id: string;
    workspaceId: string;
    chats: boolean;
    live: () => boolean;
  };
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  private: boolean;
  filesRoot: string;
}

export interface SocketDoor {
  upstream?: (host: WorkspaceHost) => PageServer | undefined;
  identify: (request: IncomingMessage) => SocketPerson | null;
  admit?: (first: unknown) => boolean;
  signedIn: (person: SocketPerson) => boolean;
  workspacesOf: (person: SocketPerson) => WorkspaceSummary[];
  open: (
    person: SocketPerson,
    workspaceId: string,
  ) => Promise<WorkspaceHost | null>;
}

export interface Connection {
  person: SocketPerson;
  workspaceId: () => string | null;
  send: (message: ServerMessage) => void;
  close: (code: number, reason: string) => void;
}

export const accessEnded = 4003;
const admitWithinMs = 10_000;

const maxMessageBytes = 8 * 1024 * 1024;

function parsed(data: unknown): unknown {
  try {
    return JSON.parse(String(data));
  } catch {
    throw new RequestError("bad-message", "Messages are JSON");
  }
}

function decode(json: unknown): ClientMessage {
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
  const issue = result.error.issues[0];
  const field = issue?.path.join(".") ?? "";
  throw new RequestError(
    "bad-message",
    `${field === "" ? "" : `${field}: `}${issue?.message ?? "Not a valid request"}`,
  );
}

const idFields = [
  "requestId",
  "jobId",
  "questionId",
  "commentId",
  "turnId",
  "threadId",
  "chatId",
];

function aboutOf(json: unknown): {
  request?: string;
  pageId?: string;
  id?: string;
} {
  if (typeof json !== "object" || json === null) return {};
  const fields = new Map<string, unknown>(Object.entries(json));
  const text = (name: string): string | undefined => {
    const value = fields.get(name);
    return typeof value === "string" && value !== "" && value.length <= 200
      ? value
      : undefined;
  };
  const request = text("type");
  const page = pageIdSchema.safeParse(fields.get("pageId"));
  const pageId = page.success ? page.data : undefined;
  const id = idFields.map(text).find((value) => value !== undefined);
  return {
    ...(request === undefined ? {} : { request }),
    ...(pageId === undefined ? {} : { pageId }),
    ...(id === undefined ? {} : { id }),
  };
}

function connect(
  socket: WebSocket,
  person: SocketPerson,
  door: SocketDoor,
  connections: Set<Connection>,
): void {
  const own = person.paired?.chats
    ? new ComputerChats(person.paired.id)
    : undefined;
  const shown = (message: ServerMessage): ServerMessage | null => {
    if (own) return own.shown(message);
    if (!person.paired) return message;
    return message.type === "error" || pageReply(message)
      ? pageContent(message)
      : null;
  };
  const send = (message: ServerMessage): void => {
    const visible = shown(message);
    if (visible === null || socket.readyState !== socket.OPEN) return;
    const checked = serverMessageSchema.safeParse(visible);
    if (!checked.success) {
      console.error("Refused to send a malformed message", checked.error);
      return;
    }
    socket.send(JSON.stringify(checked.data));
  };
  let team:
    { pages: ReturnType<typeof openPages>; sides: ChatSides } | undefined;
  let joined: { host: WorkspaceHost; listener: Listener } | null = null;
  let queue: Promise<void> = Promise.resolve();

  const handle = async (message: ClientMessage): Promise<void> => {
    if (person.paired) {
      if (own) own.check(message);
      else pageRequest(message, false);
      if (
        message.type === "workspace.join" &&
        message.workspaceId !== person.paired.workspaceId
      )
        throw new RequestError(
          "forbidden",
          "This computer belongs to another workspace",
        );
    }
    if (message.type !== "workspace.join") {
      if (joined === null)
        throw new RequestError("bad-message", "Join a workspace first");
      if (team?.sides.sideOf(message) === "team") {
        if (message.type === "page.steps")
          joined.host.agents.mentions.typed(joined.listener, message);
        team.pages.write(message);
        return;
      }
      await joined.host.handle(joined.listener, message);
      return;
    }
    const host = await door.open(person, message.workspaceId);
    if (host === null) {
      throw new RequestError("not-found", "No such workspace");
    }
    team?.pages.leave();
    team = undefined;
    if (joined !== null) await joined.host.leave(joined.listener);
    joined = null;
    const target = door.upstream?.(host);
    const sides = new ChatSides(target?.chats ?? false, send);
    if (target) {
      const pages = openPages(
        target,
        message,
        (reply) => {
          const content = target.chats ? reply : pageContent(reply);
          host.agents.teamEdits?.decorate(content);
          sides.receive(content, "team");
        },
        () => {
          socket.close(4002, "Team connection closed");
        },
      );
      team = { pages, sides };
      if (socket.readyState !== socket.OPEN) pages.leave();
      await pages.ready;
    }
    const listener: Listener = {
      userId: person.userId,
      name: person.name,
      pagesOnly: !!person.paired,
      clientId: message.clientId,
      send: target
        ? (reply) => {
            if (localReplies.has(reply.type)) sides.receive(reply, "local");
          }
        : send,
      close: () => {
        socket.close(4001, "This tab id joined again elsewhere");
      },
    };
    await host.join(listener);
    joined = { host, listener };
  };

  socket.on("message", (data) => {
    let json: unknown = null;
    queue = queue
      .then(() => {
        if (!door.signedIn(person)) {
          socket.close(accessEnded, "Your session ended");
          return;
        }
        json = parsed(data);
        return handle(decode(json));
      })
      .catch((error: unknown) => {
        const about = aboutOf(json);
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
  const connection: Connection = {
    person,
    workspaceId: () => joined?.host.id ?? null,
    send,
    close: (code, reason) => {
      socket.close(code, reason);
    },
  };
  connections.add(connection);
  socket.on("close", () => {
    team?.pages.leave();
    connections.delete(connection);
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
    workspaces: door.workspacesOf(person),
  });
}

export type Upgrade = (
  request: IncomingMessage,
  stream: Duplex,
  head: Buffer,
) => void;

export function acceptSockets(
  server: Server,
  door: SocketDoor,
  routes: ReadonlyMap<string, Upgrade> = new Map(),
): { sockets: WebSocketServer; connections: ReadonlySet<Connection> } {
  const connections = new Set<Connection>();
  const sockets = new WebSocketServer({
    noServer: true,
    maxPayload: maxMessageBytes,
  });
  server.on("upgrade", (request, stream, head) => {
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    const route = routes.get(pathname);
    if (route !== undefined) {
      route(request, stream, head);
      return;
    }
    const person = pathname === "/socket" ? door.identify(request) : null;
    if (person === null) {
      stream.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      return;
    }
    sockets.handleUpgrade(request, stream, head, (socket) => {
      const { admit } = door;
      if (admit === undefined) {
        connect(socket, person, door, connections);
        return;
      }
      const late = setTimeout(() => {
        socket.close(accessEnded, "Send the key first");
      }, admitWithinMs);
      socket.once("message", (data) => {
        clearTimeout(late);
        let first: unknown;
        try {
          first = parsed(data);
        } catch {
          first = null;
        }
        if (admit(first)) connect(socket, person, door, connections);
        else socket.close(accessEnded, "Open CoNotes from its link");
      });
      socket.once("close", () => {
        clearTimeout(late);
      });
    });
  });
  return { sockets, connections };
}
