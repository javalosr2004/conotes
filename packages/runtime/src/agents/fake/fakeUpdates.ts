import { z } from "zod";
import { resolve } from "node:path";
import type {
  SessionUpdate,
  ToolCallContent,
  ToolCallUpdate,
} from "@agentclientprotocol/sdk";
import type { ScenarioStep, UpdateStep } from "./scenario";

type ToolStep = Extract<UpdateStep, { type: "toolCall" | "toolCallUpdate" }>;

function toolCallFields(step: ToolStep, cwd: string) {
  const content = step.content?.map((item): ToolCallContent =>
    item.type === "diff" ? { ...item, path: resolve(cwd, item.path) } : item,
  );
  const locations = step.locations?.map((location) => ({
    path: resolve(cwd, location.path),
  }));
  return {
    ...(content === undefined ? {} : { content }),
    ...(locations === undefined ? {} : { locations }),
    ...("rawInput" in step ? { rawInput: step.rawInput } : {}),
  };
}

export function sessionUpdateFor(step: UpdateStep, cwd: string): SessionUpdate {
  switch (step.type) {
    case "userText":
      return {
        sessionUpdate: "user_message_chunk",
        content: { type: "text", text: step.text },
      };
    case "text":
      return {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: step.text },
      };
    case "thought":
      return {
        sessionUpdate: "agent_thought_chunk",
        content: { type: "text", text: step.text },
      };
    case "toolCall":
      return {
        sessionUpdate: "tool_call",
        toolCallId: step.toolCallId,
        title: step.title,
        kind: step.kind,
        status: "pending",
        ...(step.name === undefined ? {} : { name: step.name }),
        ...toolCallFields(step, cwd),
      };
    case "toolCallUpdate":
      return {
        sessionUpdate: "tool_call_update",
        toolCallId: step.toolCallId,
        ...(step.status === undefined ? {} : { status: step.status }),
        ...(step.title === undefined ? {} : { title: step.title }),
        ...toolCallFields(step, cwd),
      };
  }
}

export function permissionCall(
  step: Extract<ScenarioStep, { type: "permission" }>,
  cwd: string,
): ToolCallUpdate {
  return {
    toolCallId: step.toolCallId,
    title: step.title,
    ...(step.kind === undefined ? {} : { kind: step.kind }),
    ...(step.locations === undefined
      ? {}
      : {
          locations: step.locations.map((location) => ({
            path: location.path.startsWith("~")
              ? location.path
              : resolve(cwd, location.path),
          })),
        }),
  };
}

export const fakeCommands = [
  { name: "review", description: "Review the open page for mistakes" },
  {
    name: "summarize",
    description: "Summarize a page in a few lines",
    input: { hint: "what to focus on" },
  },
];

export function inThreadOf(prompt: string, step: ScenarioStep): ScenarioStep {
  if (step.type !== "callTool") return step;
  const thread = /\(thread ([\w-]+)\)/.exec(prompt)?.[1] ?? "";
  const input = Object.entries(step.input).map(
    ([key, value]): [string, unknown] => [
      key,
      value === "{thread}" ? thread : value,
    ],
  );
  return { ...step, input: Object.fromEntries(input) };
}

const rawStreamRequest = z.object({
  claudeCode: z.object({
    emitRawSDKMessages: z.union([
      z.literal(true),
      z.array(z.object({ type: z.string() })),
    ]),
  }),
});

export function asksForStream(meta: unknown): boolean {
  const wanted = rawStreamRequest.safeParse(meta).data?.claudeCode;
  if (wanted === undefined) return false;
  return (
    wanted.emitRawSDKMessages === true ||
    wanted.emitRawSDKMessages.some((filter) => filter.type === "stream_event")
  );
}

export function directoriesOf(directories: string[] | null | undefined): {
  additionalDirectories?: string[];
} {
  return directories == null || directories.length === 0
    ? {}
    : { additionalDirectories: directories };
}
