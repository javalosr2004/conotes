import { isAbsolute, relative, resolve, sep } from "node:path";
import type { ToolCall, ToolCallUpdate } from "@agentclientprotocol/sdk";
import { stepKindSchema } from "@conotes/protocol";
import type { RuntimeTurnEvent, StepKind } from "@conotes/protocol";

export interface TextDiff {
  oldText: string | null;
  newText: string;
}

export type ConotesTool =
  "edit_start" | "edit_end" | "ask" | "comment" | "show";

export interface ToolState {
  id: string;
  title: string;
  kind: StepKind;
  paths: string[];
  rawInput: Record<string, unknown>;
  diffs: TextDiff[];
  conotes: ConotesTool | null;
  outside: boolean;
}

const conotesToolPattern =
  /(?:^|[^a-z])conotes(?:__|: | - |\.|_)(edit_start|edit_end|ask|comment|show)\b/i;
const pathFields = ["file_path", "path", "notebook_path"];

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }
  return Object.fromEntries(Object.entries(value));
}

function textField(
  input: Record<string, unknown>,
  name: string,
): string | null {
  const value = input[name];
  return typeof value === "string" && value !== "" ? value : null;
}

export function workspacePath(folder: string, path: string): string | null {
  const inside = relative(folder, resolve(folder, path));
  if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) {
    return null;
  }
  return inside.split(sep).join("/");
}

function conotesToolOf(call: ToolCall | ToolCallUpdate): ConotesTool | null {
  for (const label of [call.name, call.title]) {
    const match = conotesToolPattern.exec(label ?? "");
    const tool = match?.[1]?.toLowerCase();
    if (
      tool === "edit_start" ||
      tool === "edit_end" ||
      tool === "ask" ||
      tool === "comment" ||
      tool === "show"
    ) {
      return tool;
    }
  }
  return null;
}

function pathsOf(
  folder: string,
  call: ToolCall | ToolCallUpdate,
  input: Record<string, unknown>,
): { paths: string[]; outside: boolean } {
  const raw = [
    ...(call.locations ?? []).map((location) => location.path),
    ...(call.content ?? []).flatMap((item) =>
      item.type === "diff" ? [item.path] : [],
    ),
    ...pathFields.flatMap((name) => textField(input, name) ?? []),
  ];
  const named = raw.filter((path) => resolve(folder, path) !== folder);
  const inside = named.map((path) => workspacePath(folder, path));
  const paths = inside.flatMap((path) => path ?? []);
  return {
    paths: [...new Set(paths)].slice(0, 100),
    outside: inside.includes(null),
  };
}

function diffsOf(
  call: ToolCall | ToolCallUpdate,
  input: Record<string, unknown>,
): TextDiff[] {
  const oldString = textField(input, "old_string");
  const newString = input.new_string;
  const content = textField(input, "content");
  return [
    ...(call.content ?? []).flatMap((item) =>
      item.type === "diff" && (item.newText !== "" || !!item.oldText)
        ? [{ oldText: item.oldText ?? null, newText: item.newText }]
        : [],
    ),
    ...(typeof newString === "string" && (newString !== "" || oldString)
      ? [{ oldText: oldString, newText: newString }]
      : []),
    ...(content === null ? [] : [{ oldText: null, newText: content }]),
  ];
}

function titleOf(title: string | null | undefined, fallback: string): string {
  const trimmed = (title ?? "").trim();
  return (trimmed === "" ? fallback : trimmed).slice(0, 500);
}

export function startTool(folder: string, call: ToolCall): ToolState {
  const rawInput = record(call.rawInput);
  return {
    id: call.toolCallId,
    title: titleOf(call.title, "Tool"),
    kind: stepKindSchema.catch("other").parse(call.kind ?? "other"),
    ...pathsOf(folder, call, rawInput),
    rawInput,
    diffs: diffsOf(call, rawInput),
    conotes: conotesToolOf(call),
  };
}

export function updateTool(
  folder: string,
  state: ToolState,
  update: ToolCallUpdate,
): ToolState {
  const rawInput =
    update.rawInput === undefined
      ? state.rawInput
      : { ...state.rawInput, ...record(update.rawInput) };
  const { paths, outside } = pathsOf(folder, update, rawInput);
  return {
    ...state,
    title: titleOf(update.title, state.title),
    kind:
      update.kind === undefined || update.kind === null
        ? state.kind
        : stepKindSchema.catch("other").parse(update.kind),
    paths: [...new Set([...state.paths, ...paths])].slice(0, 100),
    rawInput,
    diffs: [...state.diffs, ...diffsOf(update, rawInput)],
    conotes: state.conotes ?? conotesToolOf(update),
    outside: state.outside || outside,
  };
}

export function editTargetOf(
  state: ToolState,
): { path: string; find?: string } | null {
  if (state.kind !== "edit" || state.conotes !== null) return null;
  const path = state.paths[0];
  if (path === undefined) return null;
  const find = textField(state.rawInput, "old_string");
  return find === null ? { path } : { path, find: find.slice(0, 100_000) };
}

function httpUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function sourcesOf(
  state: ToolState,
  call: ToolCall | ToolCallUpdate,
): Extract<RuntimeTurnEvent, { type: "source.found" }>[] {
  const fetched = state.kind === "fetch" ? httpUrl(state.rawInput.url) : null;
  const links = (call.content ?? []).flatMap((item) => {
    if (item.type !== "content" || item.content.type !== "resource_link") {
      return [];
    }
    const url = httpUrl(item.content.uri);
    if (url === null) return [];
    const title = (item.content.title ?? item.content.name).trim();
    return [{ url, ...(title === "" ? {} : { title: title.slice(0, 500) }) }];
  });
  return [...(fetched === null ? [] : [{ url: fetched }]), ...links].map(
    (source) => ({ type: "source.found", ...source }),
  );
}
