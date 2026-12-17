import { randomUUID } from "node:crypto";
import { realpath } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import {
  RequestError,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
} from "@agentclientprotocol/sdk";
import type { RuntimeTurnEvent } from "@conotes/protocol";
import { expandsInShell } from "./toolCalls";
import type { ToolState } from "./toolCalls";

const fileKinds = new Set(["read", "edit", "delete", "move"]);
const writeKinds = new Set(["edit", "delete", "move"]);

const refusedPrefix = "Not allowed on a shared computer: ";
const sharedOutside = `${refusedPrefix}files outside your workspace`;
const hiddenWrites = "changing hidden files or agent settings";
const sharedHidden = `${refusedPrefix}${hiddenWrites}`;

function isHidden(path: string): boolean {
  return path.split("/").some((part) => part.startsWith("."));
}

async function realInside(folder: string, path: string): Promise<boolean> {
  const root = await realpath(folder);
  let existing = resolve(folder, path);
  for (;;) {
    const real = await realpath(existing).catch(() => null);
    if (real !== null) {
      const inside = relative(root, real);
      return !inside.startsWith("..") && !isAbsolute(inside);
    }
    const parent = dirname(existing);
    if (parent === existing) return false;
    existing = parent;
  }
}

export async function checkSharedFile(
  folder: string,
  inside: string,
  writing: boolean,
): Promise<void> {
  if (writing && isHidden(inside)) {
    throw RequestError.invalidParams({ path: inside }, sharedHidden);
  }
  if (!(await realInside(folder, inside))) {
    throw RequestError.invalidParams({ path: inside }, sharedOutside);
  }
}

async function allInside(folder: string, tool: ToolState): Promise<boolean> {
  if (tool.outside) return false;
  for (const path of tool.paths) {
    if (!(await realInside(folder, path))) return false;
  }
  return true;
}

function isGrep(tool: ToolState): boolean {
  return tool.name === null ? /^grep\b/.test(tool.title) : tool.name === "Grep";
}

function patternEscapes(tool: ToolState): boolean {
  const roots = isGrep(tool) ? ["glob"] : ["pattern", "glob"];
  return roots.some((name) => {
    const value = tool.rawInput[name];
    return (
      typeof value === "string" &&
      (isAbsolute(value) || expandsInShell(value) || value.includes(".."))
    );
  });
}

export async function sharedRefusal(
  tool: ToolState,
  folder: string,
): Promise<string | null> {
  if (tool.kind === "execute") return "running commands";
  if (tool.kind === "fetch") return "using the network";
  if (tool.kind === "switch_mode") return "changing the agent's mode";
  if (fileKinds.has(tool.kind)) {
    if (tool.paths.length === 0 && !tool.outside) {
      return "files it does not name";
    }
    if (writeKinds.has(tool.kind) && tool.paths.some(isHidden)) {
      return hiddenWrites;
    }
    return (await allInside(folder, tool))
      ? null
      : "files outside your workspace";
  }
  if (tool.kind === "search") {
    return !patternEscapes(tool) && (await allInside(folder, tool))
      ? null
      : "files outside your workspace";
  }
  if (tool.kind === "other") {
    return tool.conotes === null ? "tools other than CoNotes" : null;
  }
  return "steps it cannot check";
}

export async function answerOnSharedComputer(
  tool: ToolState,
  request: RequestPermissionRequest,
  folder: string,
  event: (event: RuntimeTurnEvent) => void,
): Promise<RequestPermissionResponse> {
  const refused = await sharedRefusal(tool, folder);
  const allow = request.options.find((option) => option.kind === "allow_once");
  if (refused === null && allow !== undefined) {
    return { outcome: { outcome: "selected", optionId: allow.optionId } };
  }
  const stepId = randomUUID();
  event({
    type: "step.started",
    stepId,
    title: `${refusedPrefix}${refused ?? tool.title}`,
    kind: tool.kind,
    paths: tool.paths,
  });
  event({ type: "step.finished", stepId, status: "failed" });
  const reject = request.options.find((option) =>
    option.kind.startsWith("reject"),
  );
  return reject === undefined
    ? { outcome: { outcome: "cancelled" } }
    : { outcome: { outcome: "selected", optionId: reject.optionId } };
}
