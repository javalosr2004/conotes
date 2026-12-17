import type { Scenario } from "./scenario";

const roadmap = "Roadmap.md";
const oldLine = "Ship the editor.";
const newLine = "Ship the editor and the chat.";
const editInput = {
  file_path: roadmap,
  old_string: oldLine,
  new_string: newLine,
};
const editDiff = {
  type: "diff",
  path: roadmap,
  oldText: oldLine,
  newText: newLine,
} as const;
const notes = "Notes.md";
const chart = "Roadmap/chart.svg";
const source = "https://example.com/report";
const notesText = "# Notes\n\nWritten by the agent.\n";

export const fakeWorkspaceFiles = {
  [roadmap]: `## Q1\n\n${oldLine}\n`,
} as const;

const startQ2 = {
  type: "callTool",
  toolCallId: "edit-start-1",
  server: "conotes",
  tool: "edit_start",
  input: { path: roadmap, find: oldLine, mode: "after" },
} as const;
const q2Content = [
  { type: "text", text: "\n## Q2\n\n" },
  { type: "text", text: "- Ship comments\n" },
  { type: "text", text: "- Ship history\n" },
] as const;
const endQ2 = {
  type: "callTool",
  toolCallId: "edit-end-1",
  server: "conotes",
  tool: "edit_end",
  input: {},
} as const;
const thinkQ2 = {
  type: "thought",
  text: "Q2 ships comments and history.",
} as const;

export function askedConotesCall(
  toolCallId: string,
  tool: string,
  input: Record<string, unknown>,
): Scenario["steps"] {
  const title = `conotes: ${tool}`;
  return [
    {
      type: "toolCall",
      toolCallId,
      title,
      kind: "other",
      name: `mcp__conotes__${tool}`,
      rawInput: input,
    },
    { type: "permission", toolCallId, title, kind: "other" },
    { type: "callTool", toolCallId, server: "conotes", tool, input },
  ];
}

export const fakeJob = {
  name: "Hourly digest",
  instructions: "Write the morning digest from the latest changes.",
  cron: "0 * * * *",
  timeZone: "UTC",
};

export const fakeScenarios = {
  reply: {
    steps: [
      { type: "text", text: "Here is " },
      { type: "text", text: "a streamed " },
      { type: "text", text: "reply." },
    ],
  },
  edit: {
    steps: [
      { type: "text", text: "Updating the roadmap." },
      {
        type: "toolCall",
        toolCallId: "edit-1",
        title: `Edit ${roadmap}`,
        kind: "edit",
        name: "Edit",
        rawInput: editInput,
        content: [editDiff],
        locations: [{ path: roadmap }],
      },
      { type: "editFile", path: roadmap, oldText: oldLine, newText: newLine },
      {
        type: "toolCallUpdate",
        toolCallId: "edit-1",
        status: "completed",
        content: [editDiff],
      },
      { type: "text", text: "Done." },
    ],
  },
  streamedInput: {
    steps: [
      {
        type: "toolCall",
        toolCallId: "edit-1",
        title: "Edit",
        kind: "edit",
        name: "Edit",
        rawInput: {},
        content: [],
      },
      {
        type: "toolCallUpdate",
        toolCallId: "edit-1",
        title: `Edit ${roadmap}`,
        rawInput: { file_path: roadmap },
        locations: [{ path: roadmap }],
      },
      {
        type: "toolCallUpdate",
        toolCallId: "edit-1",
        rawInput: { file_path: roadmap, old_string: oldLine },
      },
      {
        type: "toolCallUpdate",
        toolCallId: "edit-1",
        rawInput: editInput,
        content: [editDiff],
      },
      { type: "editFile", path: roadmap, oldText: oldLine, newText: newLine },
      {
        type: "toolCallUpdate",
        toolCallId: "edit-1",
        status: "completed",
        content: [editDiff],
      },
    ],
  },
  permission: {
    steps: [
      {
        type: "toolCall",
        toolCallId: "edit-1",
        title: `Edit ${roadmap}`,
        kind: "edit",
        name: "Edit",
        rawInput: editInput,
        content: [editDiff],
      },
      { type: "permission", toolCallId: "edit-1", title: `Edit ${roadmap}` },
      { type: "editFile", path: roadmap, oldText: oldLine, newText: newLine },
      { type: "toolCallUpdate", toolCallId: "edit-1", status: "completed" },
      { type: "text", text: "Done." },
    ],
  },
  longEdit: {
    steps: [
      { type: "text", text: "Adding a Q2 section." },
      startQ2,
      ...q2Content,
      endQ2,
      { type: "text", text: "Added a Q2 section." },
    ],
    updateDelayMs: 150,
  },
  longEditAfterThinking: {
    steps: [
      { type: "text", text: "Adding a Q2 section." },
      startQ2,
      thinkQ2,
      { ...endQ2, toolCallId: "edit-end-0" },
      ...q2Content,
      endQ2,
      { type: "text", text: "Added a Q2 section." },
    ],
    updateDelayMs: 150,
  },
  longEditOnlyThinking: {
    steps: [
      { type: "text", text: "Adding a Q2 section." },
      startQ2,
      thinkQ2,
      { ...endQ2, toolCallId: "edit-end-0" },
      thinkQ2,
      endQ2,
      { type: "text", text: "I could not write the Q2 section." },
    ],
  },
  longEditArtifact: {
    steps: [
      {
        type: "callTool",
        toolCallId: "edit-start-1",
        server: "conotes",
        tool: "edit_start",
        input: { path: chart },
      },
      { type: "text", text: '<svg xmlns="http://www.w3.org/2000/svg" ' },
      { type: "text", text: 'viewBox="0 0 100 40">' },
      { type: "text", text: '<rect width="40" height="30" fill="#5b82a6"/>' },
      { type: "text", text: "</svg>\n" },
      {
        type: "callTool",
        toolCallId: "edit-end-1",
        server: "conotes",
        tool: "edit_end",
        input: {},
      },
      {
        type: "callTool",
        toolCallId: "show-1",
        server: "conotes",
        tool: "show",
        input: { path: chart },
      },
      { type: "text", text: "Drew the chart." },
    ],
  },
  conotesTools: {
    steps: [
      {
        type: "callTool",
        toolCallId: "ask-1",
        server: "conotes",
        tool: "ask",
        input: { question: "Which quarter?", choices: ["Q1", "Q2"] },
      },
      {
        type: "callTool",
        toolCallId: "comment-1",
        server: "conotes",
        tool: "comment",
        input: {
          action: "open",
          path: roadmap,
          find: oldLine,
          body: "This date moved.",
        },
      },
      { type: "text", text: "Left a comment." },
    ],
  },
  toolCalls: {
    steps: [
      {
        type: "toolCall",
        toolCallId: "read-1",
        title: `Read ${roadmap}`,
        kind: "read",
        name: "Read",
        rawInput: { file_path: roadmap },
        locations: [{ path: roadmap }],
      },
      { type: "toolCallUpdate", toolCallId: "read-1", status: "completed" },
      {
        type: "toolCall",
        toolCallId: "fetch-1",
        title: `Fetch ${source}`,
        kind: "fetch",
        name: "WebFetch",
        rawInput: { url: source, prompt: "Summarize" },
      },
      {
        type: "toolCallUpdate",
        toolCallId: "fetch-1",
        status: "completed",
        content: [
          {
            type: "content",
            content: { type: "text", text: "The report says March." },
          },
        ],
      },
      { type: "text", text: "The report says March." },
    ],
  },
  createJob: {
    steps: [
      ...askedConotesCall("job-1", "create_job", fakeJob),
      { type: "text", text: "The job is set up." },
    ],
  },
  error: {
    steps: [
      { type: "text", text: "Starting." },
      { type: "fail", message: "The agent crashed" },
    ],
  },
  slow: {
    steps: [
      { type: "text", text: "Thinking" },
      { type: "pause", ms: 30_000 },
      { type: "text", text: " for a long time." },
    ],
  },
  write: {
    steps: [
      {
        type: "toolCall",
        toolCallId: "write-1",
        title: `Write ${notes}`,
        kind: "edit",
        name: "Write",
        rawInput: { file_path: notes, content: notesText },
        content: [
          { type: "diff", path: notes, oldText: null, newText: notesText },
        ],
        locations: [{ path: notes }],
      },
      { type: "writeFile", path: notes, content: notesText },
      { type: "toolCallUpdate", toolCallId: "write-1", status: "completed" },
      { type: "text", text: `Created ${notes}.` },
    ],
  },
} satisfies Record<string, Scenario>;
