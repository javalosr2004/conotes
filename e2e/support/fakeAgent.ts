import { join } from "node:path";
import { fakeScenarios, nativeCall } from "@conotes/runtime";
import type { FakeAgent, Scenario } from "@conotes/runtime";
import { redrawInPage } from "./drawingEdits";
import { longScenarios } from "./longContent";
import { pluginScenarios } from "./pluginScenarios";

const roadmap = "Roadmap.md";
const oldLine = "Ship the editor.";
export const liveLine =
  "Ship the editor, then the chat with streamed replies, comments that reach agents and undo for every turn.";
const diff = {
  type: "diff",
  path: roadmap,
  oldText: oldLine,
  newText: liveLine,
} as const;

const liveEdit: Scenario = {
  steps: [
    { type: "text", text: "Rewriting the Q1 line." },
    {
      type: "toolCall",
      toolCallId: "live-1",
      title: "Edit",
      kind: "edit",
      name: "Edit",
      rawInput: {},
    },
    {
      type: "toolCallUpdate",
      toolCallId: "live-1",
      title: `Edit ${roadmap}`,
      rawInput: { file_path: roadmap },
      locations: [{ path: roadmap }],
    },
    {
      type: "toolCallUpdate",
      toolCallId: "live-1",
      rawInput: { file_path: roadmap, old_string: oldLine },
    },
    { type: "pause", ms: 1200 },
    {
      type: "toolCallUpdate",
      toolCallId: "live-1",
      rawInput: {
        file_path: roadmap,
        old_string: oldLine,
        new_string: liveLine,
      },
      content: [diff],
    },
    { type: "editFile", path: roadmap, oldText: oldLine, newText: liveLine },
    { type: "pause", ms: 1500 },
    {
      type: "toolCallUpdate",
      toolCallId: "live-1",
      status: "completed",
      content: [diff],
    },
    { type: "text", text: "Rewrote the Q1 line." },
  ],
};

const longEdit: Scenario = {
  steps: fakeScenarios.longEdit.steps.flatMap((step): Scenario["steps"] => {
    if (step.type === "text") return [step, { type: "pause", ms: 500 }];
    return step.tool === "edit_end"
      ? [{ type: "pause", ms: 2000 }, step]
      : [step];
  }),
};

export const writtenQ2 = [
  "## Q1\n\nShip the editor.\n\n## Q2\n\n",
  "Comments reach agents, and agents answer in the thread they were asked in.\n\n",
  "Agents write into pages while everyone watches, with \u201cUndo\u201d for each turn.\n",
].join("");

const nativeWrite: Scenario = {
  steps: [
    { type: "text", text: "Writing the Q2 plan." },
    ...nativeCall(
      {
        toolCallId: "toolu_write",
        tool: "Write",
        path: roadmap,
        input: { file_path: roadmap, content: writtenQ2 },
        newText: writtenQ2,
      },
      14,
      { pauseMs: 300 },
    ),
    { type: "text", text: "Wrote the Q2 plan." },
  ],
};

export const bedsPath = "Garden/beds.svg";
export const redrawnBeds = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 120" width="480" height="120">',
  '<rect x="10" y="20" width="140" height="80" rx="8" fill="#5d8f72" />',
  '<rect x="170" y="20" width="140" height="80" rx="8" fill="#7f8a52" />',
  '<rect x="330" y="20" width="140" height="80" rx="8" fill="#a8844c" />',
  "</svg>\n",
].join("\n");
const bedColor = { oldText: "#5d8f72", newText: "#c0392b" };

const redrawBeds: Scenario = {
  steps: [
    { type: "text", text: "Redrawing the beds." },
    { type: "pause", ms: 2500 },
    { type: "writeFile", path: bedsPath, content: redrawnBeds },
    { type: "pause", ms: 1500 },
    {
      type: "toolCall",
      toolCallId: "beds-1",
      title: `Edit ${bedsPath}`,
      kind: "edit",
      name: "Edit",
      locations: [{ path: bedsPath }],
      content: [{ type: "diff", path: bedsPath, ...bedColor }],
    },
    { type: "editFile", path: bedsPath, ...bedColor },
    { type: "toolCallUpdate", toolCallId: "beds-1", status: "completed" },
    { type: "text", text: "Redrew the beds." },
  ],
};

export const drawnBeds = [
  "\n```svg\n",
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100">',
  '<rect x="5" y="10" width="90" height="80" fill="#5d8f72"/>',
  '<rect x="105" y="10" width="90" height="80" fill="#7f8a52"/>',
  '<rect x="205" y="10" width="90" height="80" fill="#a8844c"/>',
  "</svg>\n```\n",
];

const drawBedsInPage: Scenario = {
  steps: [
    {
      type: "callTool",
      toolCallId: "draw-start",
      server: "conotes",
      tool: "edit_start",
      input: {
        path: "Garden.md",
        find: "Basil went in late and sulked until the nights warmed up.",
        mode: "after",
      },
    },
    ...drawnBeds.flatMap((text): Scenario["steps"] => [
      { type: "text", text },
      { type: "pause", ms: 600 },
    ]),
    {
      type: "callTool",
      toolCallId: "draw-end",
      server: "conotes",
      tool: "edit_end",
      input: {},
    },
    { type: "text", text: "Drew the beds." },
  ],
};

export const digestReply = "Digest written: Roadmap changed yesterday.";
export const issueReply = "Filed issue 42 on the Roadmap page.";

export const passAlong = "pass it along";

export const explainInThread = "explain the plan";

const explainPlan: Scenario = {
  steps: [
    "The **Q1 plan** has one part, see [the welcome page](Welcome.md):\n\n",
    "- Ship the editor\n- Then rest\n\n",
    '```svg\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 100">',
    '<rect x="5" y="10" width="140" height="80" fill="#5d8f72"/>',
    '<rect x="155" y="10" width="140" height="80" fill="#a8844c"/></svg>\n```\n',
  ].flatMap((text): Scenario["steps"] => [
    { type: "text", text },
    { type: "pause", ms: 700 },
  ]),
};

export const threadReply = "Hello from the thread.";

const replyInThread = (body: string): Scenario => ({
  steps: [
    {
      type: "callTool",
      toolCallId: "reply-1",
      server: "conotes",
      tool: "comment",
      input: { action: "reply", threadId: "{thread}", body },
    },
  ],
});

const handTo = (name: string, id: string): Scenario =>
  replyInThread(`[@${name}](mention:agent/${id}) ${passAlong}`);

export const claudeLikeAgent: FakeAgent = {
  directWrites: true,
  claudeCode: true,
  reportsSignIn: true,
  choices: { models: ["opus", "sonnet"], efforts: ["low", "high"] },
  scenario: nativeWrite,
  byPrompt: {
    [passAlong]: handTo("Fake agent", "agent"),
    "Which model": { steps: [{ type: "sayChoices" }] },
    "Turn the pond into beds": redrawInPage,
  },
};

export const fakeAgent: FakeAgent = {
  directWrites: true,
  askingMode: "default",
  scenario: fakeScenarios.reply,
  byPrompt: {
    ...longScenarios,
    ...pluginScenarios,
    "for a while": fakeScenarios.slow,
    "Q2 section": longEdit,
    "Only think about Q2": fakeScenarios.longEditOnlyThinking,
    "Mention the chat": fakeScenarios.edit,
    "Rewrite the Q1 line": liveEdit,
    "Write the morning digest": {
      steps: [{ type: "text", text: digestReply }],
    },
    "Issue 42": { steps: [{ type: "text", text: issueReply }] },
    "Where are you": { steps: [{ type: "sayWhere" }] },
    "Ask before": fakeScenarios.permission,
    [passAlong]: handTo("Fake claude", "claude"),
    "answer in the thread": replyInThread(threadReply),
    [explainInThread]: explainPlan,
    "Look something up": fakeScenarios.toolCalls,
    "Set up an hourly digest job": fakeScenarios.createJob,
    "Redraw the beds": redrawBeds,
    "Draw the beds in the page": drawBedsInPage,
    "Show a picture": {
      steps: [
        {
          type: "text",
          text: "Here: ![a tracker](http://127.0.0.1:9/pixel.png) and ![the plan](assets/plan.svg).",
        },
      ],
    },
  },
};

export const lockedKey = "sk-fake-e2e-6f1d";
export const lockedCode = "WDJB-MJHT";

export const lockedAgent: FakeAgent = {
  directWrites: true,
  scenario: fakeScenarios.reply,
  signIn: { key: lockedKey, code: lockedCode },
};

export function agentsToSetUp(root: string): Record<string, FakeAgent> {
  const program = (name: string): string => join(root, "bin", name);
  return {
    "claude-code": {
      scenario: fakeScenarios.reply,
      reportsSignIn: true,
      signIn: { terminalFile: join(root, "claude-signed-in") },
      catalog: {
        name: "Claude Code",
        finds: program("claude"),
        install: {
          command: "curl -fsSL https://claude.ai/install.sh | bash",
          page: "https://code.claude.com/docs/en/setup",
        },
        signInCommand: "claude auth login",
      },
    },
    codex: {
      scenario: fakeScenarios.reply,
      catalog: {
        name: "Codex",
        finds: program("codex"),
        adapter: {
          package: "@agentclientprotocol/codex-acp",
          bin: "codex-acp",
        },
        install: {
          command: "npm install -g @openai/codex",
          page: "https://github.com/openai/codex",
        },
      },
    },
    gemini: {
      scenario: fakeScenarios.reply,
      catalog: { name: "Gemini", finds: program("gemini") },
    },
  };
}
