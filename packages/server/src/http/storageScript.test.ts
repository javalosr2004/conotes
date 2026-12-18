import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { storageScript } from "./storageScript";

test("the injected API reports own writes once, remote edits and deletion, and stops listening", async () => {
  const window: {
    conotes?: {
      storage: {
        shared: {
          onChange: (
            callback: (key: string, value: unknown) => void,
          ) => () => void;
          set: (key: string, value: unknown) => Promise<void>;
          get: (key: string) => Promise<unknown>;
          delete: (key: string) => Promise<void>;
        };
      };
    };
  } = {};
  let id = 0;
  const port = {
    postMessage: (request: { id: number }) => {
      id = request.id;
    },
    onmessage: (event: unknown): void => {
      assert.fail(String(event));
    },
  };
  class Channel {
    port1 = port;
  }
  runInNewContext(storageScript.toString().slice(8, -9), {
    window: Object.assign(window, { addEventListener: () => undefined }),
    MessageChannel: Channel,
    queueMicrotask,
    URLSearchParams,
    location: { search: "" },
    parent: { postMessage: () => undefined },
  });
  assert.ok(window.conotes);
  const shared = window.conotes.storage.shared;
  const changes: unknown[] = [];
  const stop = shared.onChange((key, value) => changes.push([key, value]));
  const reply = (json: string) => {
    port.onmessage({ data: { id, result: { json } } });
  };
  reply("{}");
  const saved = shared.set("a", 1);
  reply('{"a":1}');
  await saved;
  reply('{"a":1}');
  reply('{"a":2}');
  const read = shared.get("a");
  reply('{"a":2}');
  assert.equal(await read, 2);
  const deleted = shared.delete("a");
  reply("{}");
  await deleted;
  stop();
  reply('{"b":true}');
  await Promise.resolve();
  assert.deepEqual(changes, [
    ["a", 1],
    ["a", 2],
    ["a", undefined],
  ]);
  const refused = shared.set("b", 3);
  port.onmessage({ data: { id, result: { error: "Read only" } } });
  await assert.rejects(refused, /Read only/);
});
