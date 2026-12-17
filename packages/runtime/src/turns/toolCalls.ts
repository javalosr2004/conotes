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
  name: string | null;
  rawInput: Record<string, unknown>;
  diffs: TextDiff[];
  conotes: ConotesTool | null;
  outside: boolean;
  elsewhere: string[];
}

const conotesToolPattern =
  /^(?:mcp__)?conotes(?:__|: | - |\.|_)(edit_start|edit_end|ask|comment|show)$/i;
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

export function insideAny(roots: readonly string[], path: string): boolean {
  return roots.some(
    (root) =>
      path === root || path.startsWith(root.endsWith(sep) ? root : root + sep),
  );
}

export function staysInside(
  tool: ToolState,
  places: readonly string[],
): boolean {
  return (
    tool.paths.length + tool.elsewhere.length > 0 &&
    (!tool.outside || tool.elsewhere.every((path) => insideAny(places, path)))
  );
}

export function inPlaces(
  folder: string,
  places: readonly string[],
  path: string,
): boolean {
  return (
    isAbsolute(path) &&
    workspacePath(folder, path) === null &&
    insideAny(places, path)
  );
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
  const tool = conotesToolPattern.exec(name ?? "")?.[1]?.toLowerCase();
  return tool === "edit_start" ||
    tool === "edit_end" ||
    tool === "ask" ||
    tool === "comment" ||
    tool === "show"
    ? tool
    : null;
}

function pathsOf(
  folder: string,
  call: ToolCall | ToolCallUpdate,
  input: Record<string, unknown>,
): { paths: string[]; outside: boolean; elsewhere: string[] } {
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
    elsewhere: named
      .filter((_path, index) => inside[index] === null)
      .map((path) => (expandsInShell(path) ? path : resolve(folder, path)))
      .slice(0, 100),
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
    ...pathsOf(folder, call, rawInput),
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
  const { paths, outside, elsewhere } = pathsOf(folder, update, rawInput);
  const name = state.name ?? toolNameOf(update);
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
    name,
    conotes: state.conotes ?? conotesToolOf(name),
    outside: state.outside || outside,
    elsewhere: [...new Set([...state.elsewhere, ...elsewhere])].slice(0, 100),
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
