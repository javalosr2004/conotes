import { isStatePath } from "@conotes/core";
import type {
  AgentChoice,
  RuntimeTurnEvent,
  ServerMessage,
  StepKind,
} from "@conotes/protocol";
import type { ChatBook } from "../chats/chatBook";
import type { StateFiles } from "../disk/stateFiles";
import type { PageHistory } from "../history/pageHistory";
import type { Author } from "../sync/livePage";
import type { LivePages, Subscriber } from "../sync/livePages";
import type { Presence } from "../workspace/presence";
import type { Person, Runtimes } from "./runtimes";

export type Role = "owner" | "editor" | "commenter" | "viewer";

export interface PageRef {
  pageId: string;
  path: string;
}

export interface AgentContext {
  folder: string;
  state: StateFiles;
  chats: ChatBook;
  runtimes: Runtimes;
  pages: LivePages;
  history: PageHistory;
  presence: Presence;
  pageAt: (path: string) => PageRef | null;
  pathOf: (pageId: string) => string | null;
  roleOf: (userId: string) => Role;
  nameOf: (userId: string) => string;
  tabs: () => Iterable<Subscriber>;
  broadcast: (message: ServerMessage) => void;
  wrote: (path: string, content: string | null) => void;
  rescan: () => Promise<void>;
}

export interface WritingStep {
  kind: StepKind;
  paths: readonly string[];
}

export interface RunningTurn {
  chatId: string;
  turnId: string;
  runtimeId: string;
  agent: AgentChoice;
  agentName: string;
  startedBy: Person;
  role: Role;
  edits: Set<string>;
  writingSteps: Map<string, WritingStep>;
  holds: Map<string, Promise<() => Promise<void>>>;
  fileBefore: Map<string, string | null>;
  touched: Set<string>;
  stopTimer: NodeJS.Timeout | null;
}

const writingKinds = new Set<StepKind>([
  "edit",
  "delete",
  "move",
  "execute",
  "other",
]);

export function stepMayWrite(kind: StepKind): boolean {
  return writingKinds.has(kind);
}

export function mayHaveWritten(turn: RunningTurn, path: string): boolean {
  return [...turn.writingSteps.values()].some((step) =>
    step.paths.includes(path),
  );
}

export function noteWritingStep(
  turn: RunningTurn,
  event: RuntimeTurnEvent,
): readonly string[] {
  if (event.type === "step.started" && stepMayWrite(event.kind)) {
    turn.writingSteps.set(event.stepId, {
      kind: event.kind,
      paths: event.paths,
    });
    return event.paths;
  }
  const known =
    event.type === "step.updated"
      ? turn.writingSteps.get(event.stepId)
      : undefined;
  if (known === undefined || event.type !== "step.updated") return [];
  turn.writingSteps.set(event.stepId, { ...known, paths: event.paths });
  return event.paths;
}

export function canEdit(role: Role): boolean {
  return role === "owner" || role === "editor";
}

export function canComment(role: Role): boolean {
  return role !== "viewer";
}

export function writeRefusal(role: Role, path: string): string | null {
  if (!canEdit(role)) return `A ${role}'s agent cannot edit`;
  if (isStatePath(path)) {
    return "CoNotes keeps its own files in .conotes; write somewhere else";
  }
  return null;
}

export function turnAuthor(turn: RunningTurn, editId: string | null): Author {
  return {
    clientId: `agent:${turn.turnId}`,
    userId: turn.startedBy.userId,
    turnId: turn.turnId,
    ...(editId === null ? {} : { editId }),
  };
}

export function caretPeer(turn: RunningTurn): {
  clientId: string;
  name: string;
  turnId: string;
} {
  return {
    clientId: `agent:${turn.turnId}`,
    name: turn.agentName,
    turnId: turn.turnId,
  };
}
