import { randomUUID } from "node:crypto";
import { isAbsolute } from "node:path";
import {
  RequestError,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
} from "@agentclientprotocol/sdk";
import type { RuntimeTurnEvent } from "@conotes/protocol";
import { rootOf, steersAgents } from "./pathRoots";
import type { Found, Roots } from "./pathRoots";
import { expandsInShell } from "./toolCalls";
import type { ToolState } from "./toolCalls";

const fileKinds = new Set(["read", "edit", "delete", "move"]);
const writeKinds = new Set(["edit", "delete", "move"]);

const refusedPrefix = "Not allowed on a shared computer: ";
const outsideFiles = "files outside your workspace";
const sharedOutside = `${refusedPrefix}${outsideFiles}`;
const hiddenWrites = "changing hidden files or agent settings";
const sharedHidden = `${refusedPrefix}${hiddenWrites}`;

export async function checkSharedFile(
  roots: Roots,
  path: string,
  writing: boolean,
): Promise<Found> {
  const found = await rootOf(roots, path);
  if (found === null) {
    throw RequestError.invalidParams({ path }, sharedOutside);
  }
  if (writing && steersAgents(found, path)) {
    throw RequestError.invalidParams({ path }, sharedHidden);
  }
  return found;
}

async function pathsRefusal(
  tool: ToolState,
  roots: Roots,
  writing: boolean,
): Promise<string | null> {
  if (tool.overflow) return outsideFiles;
  for (const path of tool.named) {
    const found = await rootOf(roots, path);
    if (found === null) return outsideFiles;
    if (writing && steersAgents(found, path)) return hiddenWrites;
  }
  return null;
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
  roots: Roots,
): Promise<string | null> {
  if (tool.kind === "execute") return "running commands";
  if (tool.kind === "fetch") return "using the network";
  if (tool.kind === "switch_mode") return "changing the agent's mode";
  if (fileKinds.has(tool.kind)) {
    if (tool.named.length === 0) return "files it does not name";
    return pathsRefusal(tool, roots, writeKinds.has(tool.kind));
  }
  if (tool.kind === "search") {
    return patternEscapes(tool)
      ? outsideFiles
      : pathsRefusal(tool, roots, false);
  }
  if (tool.kind === "other") {
    return tool.conotes === null ? "tools other than CoNotes" : null;
  }
  return "steps it cannot check";
}

export async function answerOnSharedComputer(
  tool: ToolState,
  request: RequestPermissionRequest,
  roots: Roots,
  event: (event: RuntimeTurnEvent) => void,
): Promise<RequestPermissionResponse> {
  const refused = await sharedRefusal(tool, roots);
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
