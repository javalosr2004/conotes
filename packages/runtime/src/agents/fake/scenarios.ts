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
const notesText = "# Notes\n\nWritten by the agent.\n";

export const fakeWorkspaceFiles = {
  [roadmap]: `## Q1\n\n${oldLine}\n`,
} as const;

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
      {
        type: "toolCall",
        toolCallId: "edit-start-1",
        title: "conotes: edit_start",
        kind: "other",
        name: "mcp__conotes__edit_start",
        rawInput: { path: roadmap, find: oldLine, mode: "after" },
      },
      {
        type: "toolCallUpdate",
        toolCallId: "edit-start-1",
        status: "completed",
        content: [
          {
            type: "content",
            content: {
              type: "text",
              text: `Everything you write now goes into ${roadmap} until edit_end. Write only the content.`,
            },
          },
        ],
      },
      { type: "text", text: "\n## Q2\n\n" },
      { type: "text", text: "- Ship comments\n" },
      { type: "text", text: "- Ship history\n" },
      {
        type: "toolCall",
        toolCallId: "edit-end-1",
        title: "conotes: edit_end",
        kind: "other",
        name: "mcp__conotes__edit_end",
        rawInput: {},
      },
      { type: "toolCallUpdate", toolCallId: "edit-end-1", status: "completed" },
      { type: "text", text: "Added a Q2 section." },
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
