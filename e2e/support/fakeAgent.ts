import { fakeScenarios } from "@conotes/runtime";
import type { FakeAgent, Scenario, ScenarioStep } from "@conotes/runtime";

export const fakeAgentName = "Fake agent";

const liveEdit: Scenario = {
  steps: fakeScenarios.streamedInput.steps.flatMap((step): ScenarioStep[] =>
    step.type === "editFile"
      ? [{ type: "pause", ms: 1500 }, step, { type: "pause", ms: 1500 }]
      : step.type === "toolCallUpdate" && step.status === "completed"
        ? [step, { type: "text", text: "Edited the roadmap live." }]
        : [step],
  ),
};

export const fakeAgent: FakeAgent = {
  directWrites: true,
  scenario: fakeScenarios.reply,
  byPrompt: {
    "for a while": fakeScenarios.slow,
    "Q2 section": fakeScenarios.longEdit,
    "Mention the chat": fakeScenarios.edit,
    "Edit the roadmap live": liveEdit,
    "Ask before": fakeScenarios.permission,
    "Look something up": fakeScenarios.toolCalls,
  },
};
