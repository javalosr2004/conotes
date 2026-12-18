import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgentStatus } from "@conotes/protocol";

const storage = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  },
});

const { rememberPicks, withLastPicks } = await import("./agentPicks");

const runtimeId = "11111111-1111-4111-8111-111111111111";

function agent(id: string, models: string[], efforts: string[]): AgentStatus {
  const named = (value: string) => ({ id: value, name: value });
  return {
    id,
    name: id,
    state: "ready",
    installable: false,
    custom: false,
    models: models.map(named),
    efforts: efforts.map(named),
  };
}

const claude = agent("claude-code", ["opus", "sonnet"], ["low", "high"]);
const codex = agent("codex", ["astra", "sol"], ["medium", "max"]);

test("each agent comes back with the model and effort last picked for it", () => {
  storage.clear();
  rememberPicks({
    runtimeId,
    agent: "claude-code",
    model: "sonnet",
    effort: "high",
  });
  rememberPicks({ runtimeId, agent: "codex", model: "sol" });
  assert.deepEqual(withLastPicks({ runtimeId, agent: "claude-code" }, claude), {
    runtimeId,
    agent: "claude-code",
    model: "sonnet",
    effort: "high",
  });
  assert.deepEqual(withLastPicks({ runtimeId, agent: "codex" }, codex), {
    runtimeId,
    agent: "codex",
    model: "sol",
  });
});

test("a pick made now wins over the last one, and a pick the agent no longer offers is dropped", () => {
  storage.clear();
  rememberPicks({
    runtimeId,
    agent: "claude-code",
    model: "haiku",
    effort: "high",
  });
  assert.deepEqual(
    withLastPicks({ runtimeId, agent: "claude-code", effort: "low" }, claude),
    { runtimeId, agent: "claude-code", effort: "low" },
  );
  assert.deepEqual(
    withLastPicks({ runtimeId, agent: "claude-code" }, undefined),
    {
      runtimeId,
      agent: "claude-code",
    },
  );
});

test("unreadable saved picks are ignored", () => {
  storage.set("conotes:agent-picks", "{not json");
  assert.deepEqual(withLastPicks({ runtimeId, agent: "codex" }, codex), {
    runtimeId,
    agent: "codex",
  });
});
