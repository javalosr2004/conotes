import assert from "node:assert/strict";
import { test } from "node:test";
import type { OpenedSession } from "./agentHost";
import { askingModeOf, modeChoiceOf } from "./askingMode";
import { catalog } from "./catalog";

const modes = (current: string, ...ids: string[]): OpenedSession => ({
  sessionId: "s1",
  configOptions: [],
  modes: {
    currentModeId: current,
    availableModes: ids.map((id) => ({ id, name: id })),
  },
});

test("an agent's modes come from its mode option or its mode list", () => {
  assert.equal(
    modeChoiceOf({ sessionId: "s1", configOptions: [], modes: null }),
    null,
  );
  assert.deepEqual(
    modeChoiceOf(modes("bypassPermissions", "default", "bypassPermissions")),
    {
      ids: ["default", "bypassPermissions"],
      configId: null,
    },
  );
  assert.deepEqual(
    modeChoiceOf({
      sessionId: "s1",
      modes: null,
      configOptions: [
        {
          id: "mode",
          name: "Mode",
          category: "mode",
          type: "select",
          currentValue: "full-access",
          options: [
            { value: "read-only", name: "Read only" },
            { value: "full-access", name: "Full access" },
          ],
        },
      ],
    }),
    { ids: ["read-only", "full-access"], configId: "mode" },
  );
});

test("another person's turn runs only on an agent known to ask first, held to its asking mode", () => {
  const choice = { ids: ["default", "bypassPermissions"], configId: null };
  assert.deepEqual(askingModeOf(null, "default"), { kind: "none" });
  assert.deepEqual(askingModeOf(null, undefined), { kind: "refused" });
  assert.deepEqual(askingModeOf(choice, "default"), {
    kind: "set",
    modeId: "default",
    configId: null,
  });
  assert.deepEqual(askingModeOf(choice, undefined), { kind: "refused" });
  assert.deepEqual(askingModeOf(choice, "plan"), { kind: "refused" });
});

test("Claude Code sessions for other people load none of the owner's settings", () => {
  const claudeCode = catalog.find((agent) => agent.id === "claude-code");
  assert.deepEqual(claudeCode?.sessionMetaForOthers, {
    claudeCode: { options: { settingSources: [] } },
  });
});
