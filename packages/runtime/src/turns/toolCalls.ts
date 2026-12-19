import { isAbsolute, relative, resolve, sep } from "node:path";
import type { ToolCall, ToolCallUpdate } from "@agentclientprotocol/sdk";
import { isServerTool, stepKindSchema } from "@conotes/protocol";
import type {
  RuntimeTurnEvent,
  ServerToolName,
  StepKind,
} from "@conotes/protocol";

export interface TextDiff {
  oldText: string | null;
  newText: string;
}

const localTools = [
  "edit_start",
  "edit_end",
  "ask",
  "show",
  "add_file",
] as const;

export type ConotesTool = (typeof localTools)[number] | ServerToolName;

export interface ToolState {
  id: string;
  title: string;
  kind: StepKind;
  paths: string[];
  name: string | null;
  rawInput: Record<string, unknown>;
  diffs: TextDiff[];
  conotes: ConotesTool | null;
  named: string[];
  overflow: boolean;
}

const conotesToolPattern = /^(?:mcp__)?conotes(?:__|: | - |\.|_)(\w+)$/i;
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

export function expandsInShell(path: string): boolean {
  return /^[~$%]/.test(path);
}

export function absoluteIn(folder: string, path: string): string {
  return expandsInShell(path) || isAbsolute(path)
    ? path
    : `${folder}${sep}${path}`;
}

export function workspacePath(folder: string, path: string): string | null {
  if (expandsInShell(path)) return null;
  const inside = relative(folder, resolve(folder, path));
  if (inside === "" || inside.startsWith("..") || isAbsolute(inside)) {
    return null;
  }
  return inside.split(sep).join("/");
}

function toolNameOf(call: ToolCall | ToolCallUpdate): string | null {
  if (call.name) return call.name;
  const meta = record(record(call._meta).claudeCode);
  return typeof meta.toolName === "string" && meta.toolName !== ""
    ? meta.toolName
    : null;
}

function conotesToolOf(name: string | null): ConotesTool | null {
  const tool = conotesToolPattern.exec(name ?? "")?.[1]?.toLowerCase() ?? "";
  if (isServerTool(tool)) return tool;
  return localTools.find((local) => local === tool) ?? null;
}

const pathLimit = 100;

function pathsOf(
  folder: string,
  call: ToolCall | ToolCallUpdate,
  input: Record<string, unknown>,
): { paths: string[]; named: string[] } {
  const raw = [
    ...(call.locations ?? []).map((location) => location.path),
    ...(call.content ?? []).flatMap((item) =>
      item.type === "diff" ? [item.path] : [],
    ),
    ...pathFields.flatMap((name) => textField(input, name) ?? []),
  ];
  const named = [
    ...new Set(
      raw
        .filter((path) => resolve(folder, path) !== folder)
        .map((path) => absoluteIn(folder, path)),
    ),
  ];
  return {
    paths: named.flatMap((path) => workspacePath(folder, path) ?? []),
    named,
  };
}

function withNamed(
  before: { paths: string[]; named: string[]; overflow: boolean },
  found: { paths: string[]; named: string[] },
): { paths: string[]; named: string[]; overflow: boolean } {
  const named = [...new Set([...before.named, ...found.named])];
  return {
    paths: [...new Set([...before.paths, ...found.paths])].slice(0, pathLimit),
    named: named.slice(0, pathLimit),
    overflow: before.overflow || named.length > pathLimit,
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
  const name = toolNameOf(call);
  return {
    id: call.toolCallId,
    title: titleOf(call.title, "Tool"),
    kind: stepKindSchema.catch("other").parse(call.kind ?? "other"),
    ...withNamed(
      { paths: [], named: [], overflow: false },
      pathsOf(folder, call, rawInput),
    ),
    name,
    rawInput,
    diffs: diffsOf(call, rawInput),
    conotes: conotesToolOf(name),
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
  const name = state.name ?? toolNameOf(update);
  return {
    ...state,
    title: titleOf(update.title, state.title),
    kind:
      update.kind === undefined || update.kind === null
        ? state.kind
        : stepKindSchema.catch("other").parse(update.kind),
    ...withNamed(state, pathsOf(folder, update, rawInput)),
    rawInput,
    diffs: [...state.diffs, ...diffsOf(update, rawInput)],
    name,
    conotes: state.conotes ?? conotesToolOf(name),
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
