import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgentStatus, RuntimeSummary } from "@conotes/protocol";
import { signInWait } from "./agentChoice";

const agent: AgentStatus = {
  id: "codex",
  name: "Codex",
  state: "needs-sign-in",
  installable: true,
  custom: false,
  models: [],
  efforts: [],
};

function runtimeWith(
  state: AgentStatus["state"],
  local: boolean,
): ReadonlyMap<string, RuntimeSummary> {
  return new Map([
    [
      "mac",
      {
        id: "mac",
        name: "MacBook",
        local,
        folder: "/notes",
        permissionDefault: "ask",
        maxTurns: 4,
        agents: [{ ...agent, state }],
        owner: "ana",
        online: true,
        shared: false,
        working: 1,
        publicKey: "QUJDREVGR0hJSktMTU5PUA==",
      },
    ],
  ]);
}

const choice = { runtimeId: "mac", agent: "codex" };

test("a turn on an agent that needs sign-in says where to sign in", () => {
  assert.equal(
    signInWait(runtimeWith("needs-sign-in", false), choice),
    "Waiting for you to sign in to Codex on MacBook",
  );
  assert.equal(
    signInWait(runtimeWith("needs-sign-in", true), choice),
    "Waiting for you to sign in to Codex on this computer",
  );
  assert.equal(signInWait(runtimeWith("ready", false), choice), null);
  assert.equal(signInWait(new Map(), choice), null);
});
