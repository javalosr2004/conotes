import type { Page, WebSocketRoute } from "@playwright/test";
import { z } from "zod";

const messageSchema = z.looseObject({ type: z.string() });

export type Message = z.infer<typeof messageSchema>;

export interface SocketTap {
  sent: () => readonly Message[];
  received: () => readonly Message[];
  drop: () => Promise<void>;
  sendToServer: (message: Message) => void;
}

function parse(message: string | Buffer): Message | null {
  return typeof message === "string"
    ? messageSchema.parse(JSON.parse(message))
    : null;
}

export async function tapSocket(page: Page): Promise<SocketTap> {
  const sent: Message[] = [];
  const received: Message[] = [];
  const routes: WebSocketRoute[] = [];
  const servers: WebSocketRoute[] = [];
  await page.routeWebSocket(/\/socket$/, (socket) => {
    routes.push(socket);
    const server = socket.connectToServer();
    servers.push(server);
    socket.onMessage((message) => {
      const parsed = parse(message);
      if (parsed !== null) sent.push(parsed);
      server.send(message);
    });
    server.onMessage((message) => {
      const parsed = parse(message);
      if (parsed !== null) received.push(parsed);
      socket.send(message);
    });
  });
  return {
    sent: () => sent,
    received: () => received,
    sendToServer: (message) => {
      servers.at(-1)?.send(JSON.stringify(message));
    },
    drop: async () => {
      const open = routes.splice(0);
      await Promise.all(open.map((socket) => socket.close({ code: 4000 })));
    },
  };
}
