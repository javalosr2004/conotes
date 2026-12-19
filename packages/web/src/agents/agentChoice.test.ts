import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgentStatus, RuntimeSummary } from "@conotes/protocol";
import {
  agentLabel,
  agentOptions,
  besideChat,
  signInOptions,
  signInWait,
} from "./agentChoice";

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
        agentHandoffs: 10,
        membersUnlimited: false,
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

test("computers others share come after your own", () => {
  const ready = runtimeWith("ready", false).get("mac");
  assert.ok(ready !== undefined);
  const runtimes = new Map([
    ["shared", { ...ready, id: "shared", owner: "ana", shared: true }],
    ["mine", { ...ready, id: "mine", owner: "ben", online: false }],
  ]);
  const order = (me: string | null): string[] =>
    agentOptions(runtimes, me).map((option) => option.runtime.id);
  assert.deepEqual(order("ben"), ["mine", "shared"]);
  assert.deepEqual(order(null), ["shared", "mine"]);
});

test("the picker offers sign-in for your own online agents that need it", () => {
  const offered = (
    runtimes: ReadonlyMap<string, RuntimeSummary>,
    me: string | null,
  ): string[] =>
    signInOptions(runtimes, me).map(
      (option) => `${option.runtime.id}/${option.agent.id}`,
    );
  assert.deepEqual(offered(runtimeWith("needs-sign-in", true), null), [
    "mac/codex",
  ]);
  assert.deepEqual(offered(runtimeWith("needs-sign-in", false), "ana"), [
    "mac/codex",
  ]);
  assert.deepEqual(offered(runtimeWith("needs-sign-in", false), "ben"), []);
  assert.deepEqual(offered(runtimeWith("ready", true), null), []);
  const offline = runtimeWith("needs-sign-in", true).get("mac");
  assert.ok(offline !== undefined);
  assert.deepEqual(
    offered(new Map([["mac", { ...offline, online: false }]]), null),
    [],
  );
});

test("an agent that works only here comes last, says so, and keeps its own chats", () => {
  const ready = runtimeWith("ready", false).get("mac");
  assert.ok(ready !== undefined);
  const runtimes = new Map<string, RuntimeSummary>([
    ["here", { ...ready, id: "here", local: true, onlyHere: true }],
    ["web", { ...ready, id: "web" }],
  ]);
  assert.deepEqual(
    agentOptions(runtimes).map((option) => agentLabel(option, runtimes)),
    ["Codex", "Codex, only on this computer"],
  );
  const beside = (runtimeId: string) => [
    ...besideChat(runtimes, { ...choice, runtimeId }).keys(),
  ];
  assert.deepEqual(beside("here"), ["here"]);
  assert.deepEqual(beside("web"), ["web"]);
});
