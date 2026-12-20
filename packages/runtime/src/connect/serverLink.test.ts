import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { test } from "node:test";
import { WebSocketServer } from "ws";
import { linkToServer } from "./serverLink";

test(
  "a computer reconnects when a socket left open during sleep stops answering",
  { timeout: 5000 },
  async (context) => {
    const server = new WebSocketServer({
      host: "127.0.0.1",
      port: 0,
      autoPong: false,
    });
    await once(server, "listening");
    context.after(() => {
      for (const client of server.clients) client.terminate();
      server.close();
    });
    const address = server.address();
    assert.ok(address !== null && typeof address === "object");
    context.mock.timers.enable({ apis: ["setInterval"] });
    const connections = new EventEmitter();
    const opened = once(connections, "opened");
    const events: string[] = [];
    const link = linkToServer({
      server: `http://127.0.0.1:${String(address.port)}`,
      token: "paired",
      computer: {},
      retryMs: 1,
      opened: () => {
        connections.emit("opened");
        events.push("opened");
      },
      dropped: () => {
        events.push("dropped");
      },
      receive: () => undefined,
      ended: (reason) => {
        events.push(reason);
      },
    });
    context.after(link.close);
    await opened;
    const [socket] = server.clients;
    assert.ok(socket);
    const probe = once(socket, "ping");
    context.mock.timers.tick(10_000);
    await probe;
    const acknowledged = once(socket, "pong");
    socket.pong();
    socket.ping();
    await acknowledged;
    const unanswered = once(socket, "ping");
    context.mock.timers.tick(10_000);
    await unanswered;
    assert.deepEqual(events, ["opened"]);
    const reopened = once(connections, "opened");
    context.mock.timers.tick(10_000);
    await reopened;
    assert.deepEqual(events, ["opened", "dropped", "opened"]);
  },
);
