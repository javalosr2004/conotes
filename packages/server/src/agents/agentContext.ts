import type { TeamEdits } from "./teamEdits";
import { canEditAs, isStatePath, lowerRole } from "@conotes/core";
import { stateRefusal } from "../disk/realTarget";
import type {
  AgentChoice,
  Role,
  RuntimeTurnEvent,
  ServerMessage,
  StepKind,
} from "@conotes/protocol";
import type { ChatBook } from "../chats/chatBook";
import type { StateFiles } from "../disk/stateFiles";
import type { PageHistory } from "../history/pageHistory";
import type { Author } from "../sync/livePage";
import type { LivePages, Subscriber } from "../sync/livePages";
import type { MirrorOwner } from "../mirror/mirrorFeed";
import type { MirrorWrites } from "../mirror/mirrorWrites";
import type { AnswerTree } from "../pages/treeRequests";
import type { Plugins } from "../plugins/plugins";
import type { Presence } from "../workspace/presence";
import type { Tree } from "../workspace/scanTree";
import type { Person, Runtimes } from "./runtimes";

export type { Role };

export interface PageRef {
  pageId: string;
  path: string;
}

export interface AgentContext {
  teamEdits?: TeamEdits | undefined;
  folder: string;
  state: StateFiles;
  chats: ChatBook;
  runtimes: Runtimes;
  pages: LivePages;
  history: PageHistory;
  presence: Presence;
  pageAt: (path: string) => PageRef | null;
  pathOf: (pageId: string) => string | null;
  workspaceRole: (userId: string) => Role;
  roleAt: (userId: string, path: string) => Role | null;
  isMember: (userId: string) => boolean;
  nameOf: (userId: string) => string;
  people: () => { userId: string; name: string }[];
  roleOn: (userId: string, pageId: string) => Role | null;
  tabs: () => Iterable<Subscriber>;
  tree: () => Tree;
  answerTree: AnswerTree;
  broadcast: (message: ServerMessage) => void;
  wrote: (path: string, content: string | null) => void;
  rescan: () => Promise<void>;
  mirrors: MirrorWrites;
  plugins: Plugins | null;
}

export interface WritingStep {
  kind: StepKind;
  paths: readonly string[];
}

export interface RunningTurn {
  pageEdit?: {
    marks?: { id: string; pageId: string; agent: string }[];
    outcome: "opened" | "refused" | "applied" | "rejected";
  };
  chatId: string;
  turnId: string;
  chain: string;
  runtimeId: string;
  agent: AgentChoice;
  agentName: string;
  startedBy: Person;
  attended: boolean;
  over: boolean;
  answering: string | null;
  role: Role;
  edits: Set<string>;
  writingSteps: Map<string, WritingStep>;
  holds: Map<string, Promise<() => Promise<void>>>;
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

export function turnRoleAt(
  context: Pick<AgentContext, "roleAt">,
  turn: RunningTurn,
  path: string,
): Role | null {
  return lowerRole(turn.role, context.roleAt(turn.startedBy.userId, path));
}

export function mirrorWriteRole(
  context: Pick<AgentContext, "roleAt" | "runtimes">,
  mirror: MirrorOwner,
  running: boolean,
  path: string,
): Role | null {
  const own = context.roleAt(mirror.ownerId, path);
  const computerOwner = context.runtimes.get(mirror.runtimeId)?.owner.userId;
  if (mirror.ownerId === computerOwner) return own;
  if (!running || computerOwner === undefined || own === null) return null;
  return lowerRole(own, context.roleAt(computerOwner, path));
}

export function writeRefusal(role: Role | null, path: string): string | null {
  if (role === null) return "This agent cannot open that page";
  if (!canEditAs(role)) return `A ${role}'s agent cannot edit`;
  return isStatePath(path) ? stateRefusal : null;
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
