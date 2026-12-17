import assert from "node:assert/strict";
import { test } from "node:test";
import type { RuntimeSummary, TreeEntry } from "@conotes/protocol";
import { typedTrigger } from "../menus/textTrigger";
import { commandChoices, contextChoices } from "./composerChoices";

const commands = [
  { name: "review", description: "Review the open page" },
  { name: "summarize", description: "", hint: "what to focus on" },
];

function runtime(id: string, owner: string): RuntimeSummary {
  return {
    id,
    name: id,
    local: false,
    folder: "/notes",
    permissionDefault: "ask",
    agentHandoffs: 10,
    membersUnlimited: false,
    maxTurns: 4,
    agents: [
      {
        id: "codex",
        name: "Codex",
        state: "ready",
        installable: true,
        custom: false,
        models: [],
        efforts: [],
      },
    ],
    owner,
    online: true,
    shared: true,
    working: 0,
    publicKey: "QUJDREVGR0hJSktMTU5PUA==",
  };
}

function page(id: string, title: string): TreeEntry {
  return { kind: "page", path: `${title}.md`, id, title };
}

test("a slash opens commands only at the start of the message", () => {
  assert.deepEqual(typedTrigger("/rev", 4, "/", true), {
    from: 0,
    to: 4,
    query: "rev",
  });
  assert.deepEqual(typedTrigger("  /", 3, "/", true), {
    from: 2,
    to: 3,
    query: "",
  });
  assert.equal(typedTrigger("see a/b", 7, "/", true), null);
  assert.equal(typedTrigger("/review now", 11, "/", true), null);
});

test("an at sign opens after a space and closes at the next space", () => {
  assert.deepEqual(typedTrigger("ask @co", 7, "@", false), {
    from: 4,
    to: 7,
    query: "co",
  });
  assert.equal(typedTrigger("mail ana@x", 10, "@", false), null);
  assert.equal(typedTrigger("ask @codex to", 13, "@", false), null);
});

test("commands match by the start of their name and keep their description", () => {
  assert.deepEqual(
    commandChoices(commands, "re").map((item) => [item.label, item.detail]),
    [["/review", "Review the open page"]],
  );
  assert.deepEqual(
    commandChoices(commands, "").map((item) => item.label),
    ["/review", "/summarize"],
  );
  assert.deepEqual(commandChoices(commands, "unknown"), []);
  assert.deepEqual(commandChoices([], ""), []);
});

test("an at sign offers each agent once, then pages, matched by name", () => {
  const runtimes = new Map([
    ["theirs", runtime("theirs", "bo")],
    ["mine", runtime("mine", "ana")],
  ]);
  const entries = [page("p1", "Plan"), page("p2", "Notes")];
  const all = contextChoices(runtimes, entries, "ana", "");
  assert.deepEqual(
    all.map((item) => item.label),
    ["Codex", "Plan", "Notes"],
  );
  const agent = all[0];
  assert.ok(agent?.kind === "agent");
  assert.equal(agent.choice.runtimeId, "mine");
  assert.deepEqual(
    contextChoices(runtimes, entries, "ana", "pla").map((item) => item.id),
    ["page/p1"],
  );
});
