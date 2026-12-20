import { z } from "zod";
import { storedValueSchema } from "@conotes/protocol";
import { askServer } from "../accounts/accountApi";
import type { Dispose, PluginStorage } from "../app/api";
import type { Workspace } from "../workspace/workspace";

const storageResponseSchema = z.object({ json: z.string() });
const storedRecordSchema = z.record(z.string(), storedValueSchema);

export function createPluginStorage(
  workspace: Workspace,
  id: string,
  scope: "mine" | "shared",
  track: (off: Dispose) => Dispose,
  call: (name: string, run: () => unknown) => void,
): PluginStorage {
  const listeners = new Set<(key: string, value: unknown) => unknown>();
  let previous: Map<string, unknown> | undefined;
  let generation = 0;
  let applied = 0;
  let alive = true;

  async function request(operation: unknown): Promise<Map<string, unknown>> {
    const turn = ++generation;
    const answer = await askServer(
      "/api/plugins",
      { action: "storage", workspace: workspace.id, id, scope, operation },
      storageResponseSchema,
    );
    if (!answer.ok) throw new Error(answer.error.message);
    const values = new Map(
      Object.entries(storedRecordSchema.parse(JSON.parse(answer.value.json))),
    );
    if (alive && turn > applied) {
      applied = turn;
      const before = previous;
      previous = values;
      if (before !== undefined) {
        for (const key of new Set([...before.keys(), ...values.keys()])) {
          if (
            JSON.stringify(before.get(key)) === JSON.stringify(values.get(key))
          ) {
            continue;
          }
          for (const listener of listeners) {
            call(scope, (): unknown =>
              listener(key, structuredClone(values.get(key))),
            );
          }
        }
      }
    }
    return structuredClone(values);
  }

  const read = (): Promise<Map<string, unknown>> => request({ op: "read" });

  function refresh(): void {
    call(scope, read);
  }

  track(() => {
    alive = false;
    listeners.clear();
  });
  track(
    workspace.client.onMessage((message) => {
      if (
        listeners.size > 0 &&
        (message.type === "workspace.joined" ||
          (message.type === "plugins.changed" && message.scope === scope))
      ) {
        refresh();
      }
    }),
  );

  return {
    async get(key) {
      return (await read()).get(key);
    },
    async entries() {
      return [...(await read()).entries()];
    },
    async set(key, value) {
      await request({ op: "set", key, json: JSON.stringify(value) });
    },
    async delete(key) {
      await request({ op: "delete", key });
    },
    onChange(listener) {
      listeners.add(listener);
      if (previous === undefined) refresh();
      return track(() => {
        listeners.delete(listener);
      });
    },
  };
}
