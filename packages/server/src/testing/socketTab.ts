import { serverMessageSchema } from "@conotes/protocol";
import type { ClientMessage, ServerMessage } from "@conotes/protocol";
import { WebSocket } from "ws";
import { eventually } from "./workspaceFolder";

export interface Tab {
  messages: ServerMessage[];
  closed: Promise<number>;
  send: (message: ClientMessage | Record<string, unknown>) => void;
  next: <T extends ServerMessage["type"]>(
    type: T,
  ) => Promise<Extract<ServerMessage, { type: T }>>;
  close: () => void;
}

export async function openTab(
  url: string,
  cookie: string | null,
  origin: string | null = null,
): Promise<Tab> {
  const socket = new WebSocket(`${url.replace("http", "ws")}/socket`, {
    headers: {
      ...(cookie === null ? {} : { Cookie: cookie }),
      ...(origin === null ? {} : { Origin: origin }),
    },
  });
  const messages: ServerMessage[] = [];
  socket.on("message", (data) => {
    if (Buffer.isBuffer(data)) {
      messages.push(serverMessageSchema.parse(JSON.parse(data.toString())));
    }
  });
  const closed = new Promise<number>((done) => {
    socket.once("close", done);
  });
  await new Promise((done, fail) => {
    socket.once("open", done);
    socket.once("error", fail);
  });
  let read = 0;
  return {
    messages,
    closed,
    send: (message) => {
      socket.send(JSON.stringify(message));
    },
    next: async <T extends ServerMessage["type"]>(type: T) => {
      const isType = (
        message: ServerMessage,
      ): message is Extract<ServerMessage, { type: T }> =>
        message.type === type;
      return eventually(() => {
        const index = messages.findIndex(
          (message, at) => at >= read && isType(message),
        );
        const found = messages[index];
        if (found === undefined || !isType(found)) return null;
        read = index + 1;
        return found;
      });
    },
    close: () => {
      socket.close();
    },
  };
}

export async function openLocalTab(
  url: string,
  key: string,
  origin: string | null = null,
): Promise<Tab> {
  const tab = await openTab(url, null, origin);
  tab.send({ v: 1, type: "local.key", key });
  return tab;
}
