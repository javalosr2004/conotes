import assert from "node:assert/strict";
import { test } from "node:test";
import { connectSocket } from "./socketClient";
import type { SocketHandlers } from "./socketClient";

function harness() {
  const sockets: {
    handlers: SocketHandlers;
    sent: string[];
    closed: boolean;
  }[] = [];
  const timers: { run: () => void; delay: number }[] = [];
  const bad: unknown[] = [];
  const client = connectSocket({
    url: "ws://test/socket",
    clientId: "tab-1",
    createSocket: (_url, handlers) => {
      const sent: string[] = [];
      const socket = { handlers, sent, closed: false };
      sockets.push(socket);
      return {
        send: (data) => socket.sent.push(data),
        close: () => {
          socket.closed = true;
        },
      };
    },
    retryDelays: [100, 400],
    schedule: (run, delay) => {
      timers.push({ run, delay });
      return () => undefined;
    },
    onBadMessage: (data) => bad.push(data),
  });
  const socket = (index: number) => {
    const found = sockets[index];
    assert.ok(found, `socket ${index} exists`);
    return found;
  };
  const timer = (index: number) => {
    const found = timers[index];
    assert.ok(found, `timer ${index} exists`);
    return found;
  };
  return { client, sockets, socket, timer, bad };
}

test("messages sent before the socket opens go out once it opens", () => {
  const { client, socket } = harness();
  client.send({ type: "trash.list" });
  assert.deepEqual(socket(0).sent, []);
  assert.equal(client.status.get(), "connecting");
  socket(0).handlers.open();
  assert.equal(client.status.get(), "open");
  assert.deepEqual(
    socket(0).sent.map((text): unknown => JSON.parse(text)),
    [{ v: 1, type: "trash.list" }],
  );
});

test("a closed socket reconnects with growing delays and calls open listeners again", () => {
  const { client, socket, timer } = harness();
  let opened = 0;
  client.onOpen(() => {
    opened += 1;
  });
  socket(0).handlers.open();
  socket(0).handlers.close(1006);
  assert.equal(client.status.get(), "offline");
  timer(0).run();
  socket(1).handlers.close(1006);
  timer(1).run();
  socket(2).handlers.close(1006);
  timer(2).run();
  assert.deepEqual(
    [timer(0).delay, timer(1).delay, timer(2).delay],
    [100, 400, 400],
  );
  socket(3).handlers.open();
  assert.equal(client.status.get(), "open");
  assert.equal(opened, 2);
});

test("valid messages reach listeners, bad ones are reported, and the workspace list is kept", () => {
  const { client, socket, bad } = harness();
  const received: string[] = [];
  socket(0).handlers.open();
  socket(0).handlers.message(
    JSON.stringify({
      v: 1,
      type: "workspaces.listed",
      workspaces: [
        {
          id: "00000000-0000-4000-8000-000000000001",
          name: "Notes",
          private: true,
          filesRoot: "/files/00000000-0000-4000-8000-000000000001/",
        },
      ],
    }),
  );
  client.onMessage((message) => received.push(message.type));
  socket(0).handlers.message(
    JSON.stringify({ v: 1, type: "favorites.changed", pageIds: [] }),
  );
  socket(0).handlers.message("{not json");
  socket(0).handlers.message(
    JSON.stringify({ v: 2, type: "trash.listed", items: [] }),
  );
  assert.deepEqual(received, ["favorites.changed"]);
  assert.equal(bad.length, 2);
  assert.equal(client.workspaces.get()?.[0]?.name, "Notes");
});

test("closing the client stops reconnecting", () => {
  const { client, socket, timer } = harness();
  socket(0).handlers.open();
  client.close();
  socket(0).handlers.close(1000);
  assert.equal(socket(0).closed, true);
  assert.throws(() => timer(0));
});

test("a socket closed because access ended stops reconnecting", () => {
  const { client, socket, timer } = harness();
  socket(0).handlers.open();
  socket(0).handlers.close(4003);
  assert.equal(client.status.get(), "ended");
  assert.throws(() => timer(0));
});

test("only the mounted document can connect to its app data and a rejoin refreshes it", async (t) => {
  const { mountApp } = await import("../files/appStorage");
  const { client, socket, timer } = harness();
  socket(0).handlers.open();
  const activation = { isActive: false };
  const opened: string[] = [];
  const host = Object.assign(new EventTarget(), {
    navigator: { userActivation: activation },
  });
  const source = {};
  const { Window } = await import("happy-dom");
  Object.assign(globalThis, { document: new Window().document });
  const frame = document.createElement("iframe");
  Object.defineProperties(frame, {
    isConnected: { value: true },
    ownerDocument: { value: { defaultView: host } },
    contentWindow: { value: source },
    src: { value: "", writable: true },
  });
  const stop = mountApp(
    client,
    "/files/",
    frame,
    "/files/Plan/My%20board.html?v=1",
    (path, href) => {
      opened.push(path, href);
    },
  );
  t.after(stop);
  const nonce = new URL(frame.src, "https://example.test").searchParams.get(
    "bridge",
  );
  const hello = (sender: object, token: string | null) => {
    const { port1, port2 } = new MessageChannel();
    t.after(() => {
      port1.close();
      port2.close();
    });
    host.dispatchEvent(
      Object.assign(new Event("message"), {
        source: sender,
        data: { conotesStorage: token },
        ports: [port1],
      }),
    );
    return port2;
  };
  hello({}, nonce);
  hello(source, crypto.randomUUID());
  assert.equal(socket(0).sent.length, 0);
  hello(source, nonce);
  const port = hello(source, nonce);
  assert.equal(socket(0).sent.length, 2);
  assert.match(socket(0).sent[0] ?? "", /"path":"Plan\/My board.html"/);
  const rejected = new Promise<unknown>((resolve) => {
    port.onmessage = (event) => {
      resolve(event.data);
    };
  });
  port.postMessage({ href: "https://example.com/" });
  port.postMessage({
    id: 7,
    operation: { op: "delete", key: "x", path: "other.html" },
  });
  assert.deepEqual(await rejected, {
    id: 7,
    result: { error: "Use a string key and a JSON value." },
  });
  assert.deepEqual(opened, []);
  activation.isActive = true;
  const followed = new Promise<void>((resolve) => {
    port.onmessage = () => {
      resolve();
    };
  });
  port.postMessage({ href: "Next.md" });
  port.postMessage({ id: 8 });
  await followed;
  assert.deepEqual(opened, ["Plan/My board.html", "Next.md"]);
  socket(0).handlers.close(1006);
  timer(0).run();
  socket(1).handlers.open();
  socket(1).handlers.message(
    JSON.stringify({
      v: 1,
      type: "workspace.joined",
      workspaceId: crypto.randomUUID(),
      name: "Test",
      seq: 4,
      tree: [],
    }),
  );
  assert.equal(socket(1).sent.length, 1);
  assert.match(socket(1).sent[0] ?? "", /"op":"read"/);
  socket(1).handlers.message(
    JSON.stringify({
      v: 1,
      type: "tree.changed",
      seq: 5,
      changes: [{ kind: "removed", path: "Plan/My board.data.json" }],
    }),
  );
  assert.equal(socket(1).sent.length, 2);
});
