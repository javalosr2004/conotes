import type { Scenario, ScenarioStep } from "./scenario";

type NativeTool = "Edit" | "Write";

export interface NativeCall {
  toolCallId: string;
  tool: NativeTool;
  path: string;
  input: Record<string, string>;
  newText: string;
  oldText?: string;
}

function pieces(text: string, count: number): string[] {
  const size = Math.max(1, Math.ceil(text.length / count));
  const parts: string[] = [];
  for (let start = 0; start < text.length; start += size) {
    parts.push(text.slice(start, start + size));
  }
  return parts;
}

export function streamedToolInput(
  call: NativeCall,
  count: number,
  pauseMs = 0,
): ScenarioStep[] {
  const index = 1;
  return [
    {
      type: "rawEvent",
      event: {
        type: "content_block_start",
        index,
        content_block: {
          type: "tool_use",
          id: call.toolCallId,
          name: call.tool,
          input: {},
        },
      },
    },
    {
      type: "toolCall",
      toolCallId: call.toolCallId,
      title: call.tool,
      kind: "edit",
      name: call.tool,
      rawInput: {},
    },
    ...pieces(JSON.stringify(call.input), count).flatMap(
      (partial): ScenarioStep[] => [
        {
          type: "rawEvent",
          event: {
            type: "content_block_delta",
            index,
            delta: { type: "input_json_delta", partial_json: partial },
          },
        },
        ...(pauseMs > 0 ? [{ type: "pause", ms: pauseMs } as const] : []),
      ],
    ),
    { type: "rawEvent", event: { type: "content_block_stop", index } },
  ];
}

export function nativeCall(
  call: NativeCall,
  count: number,
  options: { pauseMs?: number; permission?: boolean } = {},
): ScenarioStep[] {
  const diff = {
    type: "diff",
    path: call.path,
    oldText: call.oldText ?? null,
    newText: call.newText,
  } as const;
  const title = `${call.tool} ${call.path}`;
  return [
    ...streamedToolInput(call, count, options.pauseMs),
    {
      type: "toolCallUpdate",
      toolCallId: call.toolCallId,
      title,
      rawInput: call.input,
      content: [diff],
      locations: [{ path: call.path }],
    },
    ...(options.permission === true
      ? [{ type: "permission", toolCallId: call.toolCallId, title } as const]
      : []),
    call.oldText === undefined
      ? { type: "writeFile", path: call.path, content: call.newText }
      : {
          type: "editFile",
          path: call.path,
          oldText: call.oldText,
          newText: call.newText,
        },
    {
      type: "toolCallUpdate",
      toolCallId: call.toolCallId,
      status: "completed",
      content: [diff],
    },
  ];
}

const roadmap = "Roadmap.md";
const oldLine = "Ship the editor.";
const q2 = `${oldLine}\n\n## Q2\n\nShip comments “that reach agents” 🚀\n\nShip history.`;

export const q2Edit: NativeCall = {
  toolCallId: "toolu_q2",
  tool: "Edit",
  path: roadmap,
  input: { file_path: roadmap, old_string: oldLine, new_string: q2 },
  oldText: oldLine,
  newText: q2,
};

export const nativeScenarios = {
  edit: {
    steps: [
      { type: "text", text: "Adding a Q2 section." },
      ...nativeCall(q2Edit, 9),
      { type: "text", text: "Added a Q2 section." },
    ],
  },
  refused: {
    steps: [
      { type: "text", text: "Adding a Q2 section." },
      ...nativeCall(q2Edit, 9, { permission: true }),
    ],
  },
} satisfies Record<string, Scenario>;
