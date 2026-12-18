import type { ChatEvent, LiveChatEvent } from "@conotes/protocol";
import type { ChatState, EditPart, TurnPart, TurnState } from "./chatState";

type TurnEvent = Exclude<
  ChatEvent,
  { type: "chat.created" | "chat.renamed" | "chat.agentChosen" }
>;
type Event<T extends ChatEvent["type"]> = Extract<ChatEvent, { type: T }>;

const liveTypes: ReadonlySet<string> = new Set<LiveChatEvent["type"]>([
  "text.delta",
  "edit.writing",
  "artifact.writing",
]);

export function isLiveChatEvent(event: ChatEvent): event is LiveChatEvent {
  return liveTypes.has(event.type);
}

export function isArtifactPath(path: string): boolean {
  return /\.(svg|html)$/i.test(path);
}

export function emptyChat(chatId: string): ChatState {
  return {
    chatId,
    title: "",
    owner: null,
    agent: null,
    createdAt: null,
    thread: null,
    turns: [],
  };
}

function replaceAt<T>(items: readonly T[], index: number, item: T): T[] {
  const copy = items.slice();
  copy[index] = item;
  return copy;
}

function lastIndexWhere<T>(
  items: readonly T[],
  match: (item: T) => boolean,
): number {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item !== undefined && match(item)) return index;
  }
  return -1;
}

function updatePart<K extends TurnPart["kind"]>(
  turn: TurnState,
  kind: K,
  match: (part: Extract<TurnPart, { kind: K }>) => boolean,
  change: (part: Extract<TurnPart, { kind: K }>) => TurnPart,
): TurnState {
  const isKind = (part: TurnPart): part is Extract<TurnPart, { kind: K }> =>
    part.kind === kind;
  const index = lastIndexWhere(
    turn.parts,
    (part) => isKind(part) && match(part),
  );
  const part = turn.parts[index];
  if (part === undefined || !isKind(part)) return turn;
  return { ...turn, parts: replaceAt(turn.parts, index, change(part)) };
}

function addPart(turn: TurnState, part: TurnPart): TurnState {
  return { ...turn, parts: [...turn.parts, part] };
}

function hasPart(turn: TurnState, match: (part: TurnPart) => boolean): boolean {
  return lastIndexWhere(turn.parts, match) !== -1;
}

function commitText(turn: TurnState, text: string): TurnState {
  const draft = turn.draft.startsWith(text)
    ? turn.draft.slice(text.length)
    : "";
  const last = turn.parts.at(-1);
  if (last?.kind === "text") {
    const merged: TurnPart = { kind: "text", text: last.text + text };
    return {
      ...turn,
      draft,
      parts: replaceAt(turn.parts, turn.parts.length - 1, merged),
    };
  }
  return { ...addPart(turn, { kind: "text", text }), draft };
}

function newEdit(
  editId: string,
  path: string,
  via: EditPart["via"],
  stepId: string | null,
): EditPart {
  return {
    kind: "edit",
    editId,
    path,
    artifact: isArtifactPath(path),
    via,
    stepId,
    status: "open",
    version: null,
    reason: null,
    movedText: null,
    writing: "",
  };
}

function settleEdit(
  turn: TurnState,
  editId: string,
  path: string,
  change: Partial<EditPart>,
): TurnState {
  const withPart = hasPart(
    turn,
    (part) => part.kind === "edit" && part.editId === editId,
  )
    ? turn
    : addPart(turn, newEdit(editId, path, null, null));
  return updatePart(
    withPart,
    "edit",
    (part) => part.editId === editId,
    (part) => ({ ...part, ...change, writing: "" }),
  );
}

function closeTurn(turn: TurnState): TurnState {
  return {
    ...turn,
    draft: "",
    parts: turn.parts.map((part): TurnPart => {
      switch (part.kind) {
        case "step":
          return part.status === "running"
            ? { ...part, status: "stopped" }
            : part;
        case "permission":
        case "question":
        case "plugin":
          return part.status === "waiting"
            ? { ...part, status: "expired" }
            : part;
        case "edit":
          return part.writing === "" ? part : { ...part, writing: "" };
        case "text":
        case "shown":
          return part;
      }
    }),
  };
}

function undo(turn: TurnState, event: Event<"turn.undone">): TurnState {
  const undone = turn.parts.map((part): TurnPart =>
    part.kind === "edit" &&
    part.status === "applied" &&
    (event.editId === null || event.editId === part.editId)
      ? { ...part, status: "undone" }
      : part,
  );
  return {
    ...turn,
    parts: undone,
    undone:
      event.editId === null
        ? { by: event.undoneBy, at: event.at }
        : turn.undone,
  };
}

function reduceTurn(turn: TurnState, event: TurnEvent): TurnState {
  switch (event.type) {
    case "turn.queued":
      return turn;
    case "turn.started":
      return { ...turn, status: "running", startedAt: event.at };
    case "session.started":
      return {
        ...turn,
        session: {
          runtimeId: event.runtimeId,
          agent: event.agent,
          sessionId: event.sessionId,
          resumed: event.resumed,
        },
      };
    case "text.delta":
      return { ...turn, draft: turn.draft + event.delta };
    case "text":
      return commitText(turn, event.text);
    case "step.started":
      if (hasPart(turn, (p) => p.kind === "step" && p.stepId === event.stepId))
        return turn;
      return addPart(turn, {
        kind: "step",
        stepId: event.stepId,
        title: event.title,
        toolKind: event.kind,
        paths: event.paths,
        status: "running",
      });
    case "step.updated":
      return updatePart(
        turn,
        "step",
        (part) => part.stepId === event.stepId,
        (part) => ({ ...part, title: event.title, paths: event.paths }),
      );
    case "step.finished":
      return updatePart(
        turn,
        "step",
        (part) => part.stepId === event.stepId,
        (part) => ({ ...part, status: event.status }),
      );
    case "edit.started":
      if (hasPart(turn, (p) => p.kind === "edit" && p.editId === event.editId))
        return turn;
      return addPart(
        turn,
        newEdit(event.editId, event.path, event.via, event.stepId),
      );
    case "edit.writing":
    case "artifact.writing":
      return updatePart(
        turn,
        "edit",
        (part) => part.editId === event.editId && part.status === "open",
        (part) => ({ ...part, writing: part.writing + event.delta }),
      );
    case "edit.applied":
      return settleEdit(turn, event.editId, event.path, {
        status: "applied",
        version: event.version,
      });
    case "edit.empty":
      return settleEdit(turn, event.editId, event.path, { status: "empty" });
    case "edit.rejected":
      return settleEdit(turn, event.editId, event.path, {
        status: "rejected",
        reason: event.reason,
      });
    case "edit.moved":
      return updatePart(
        turn,
        "edit",
        (part) => part.editId === event.editId,
        (part) => ({ ...part, status: "moved", movedText: event.text }),
      );
    case "permission.asked":
      return addPart(turn, {
        kind: "permission",
        requestId: event.requestId,
        title: event.title,
        stepId: event.stepId,
        options: event.options,
        status: "waiting",
        optionId: null,
        answeredBy: null,
      });
    case "permission.answered":
      return updatePart(
        turn,
        "permission",
        (part) => part.requestId === event.requestId,
        (part) => ({
          ...part,
          status: "answered",
          optionId: event.optionId,
          answeredBy: event.answeredBy,
        }),
      );
    case "question.asked":
      return addPart(turn, {
        kind: "question",
        questionId: event.questionId,
        text: event.text,
        choices: event.choices ?? null,
        status: "waiting",
        answer: null,
        answeredBy: null,
      });
    case "question.answered":
      return updatePart(
        turn,
        "question",
        (part) => part.questionId === event.questionId,
        (part) => ({
          ...part,
          status: "answered",
          answer: event.answer,
          answeredBy: event.answeredBy,
        }),
      );
    case "plugin.proposed":
      return addPart(turn, {
        kind: "plugin",
        proposalId: event.proposalId,
        manifest: event.manifest,
        replaces: event.replaces,
        status: "waiting",
        error: null,
      });
    case "plugin.answered":
      return updatePart(
        turn,
        "plugin",
        (part) => part.proposalId === event.proposalId,
        (part) => ({
          ...part,
          status: event.outcome,
          error: event.error ?? null,
        }),
      );
    case "source.found":
      if (turn.sources.some((source) => source.url === event.url)) return turn;
      return {
        ...turn,
        sources: [
          ...turn.sources,
          { url: event.url, title: event.title ?? null },
        ],
      };
    case "page.shown":
      return addPart(turn, { kind: "shown", path: event.path });
    case "turn.finished":
      return closeTurn({
        ...turn,
        status: event.stopReason === "cancelled" ? "cancelled" : "finished",
        stopReason: event.stopReason,
        endedAt: event.at,
      });
    case "turn.failed":
      return closeTurn({
        ...turn,
        status: "failed",
        error: event.error,
        endedAt: event.at,
      });
    case "turn.undone":
      return undo(turn, event);
  }
}

function queueTurn(state: ChatState, event: Event<"turn.queued">): ChatState {
  if (state.turns.some((turn) => turn.turnId === event.turnId)) return state;
  const turn: TurnState = {
    turnId: event.turnId,
    status: "queued",
    startedBy: event.startedBy,
    agent: event.agent,
    trigger: event.trigger,
    queuedAt: event.at,
    startedAt: null,
    endedAt: null,
    session: null,
    stopReason: null,
    error: null,
    parts: [],
    sources: [],
    draft: "",
    undone: null,
  };
  return { ...state, turns: [...state.turns, turn] };
}

export function reduceChat(state: ChatState, event: ChatEvent): ChatState {
  if (event.type === "chat.created") {
    return {
      ...state,
      title: event.title,
      owner: event.owner,
      agent: event.agent,
      createdAt: event.at,
      thread: event.thread ?? null,
    };
  }
  if (event.type === "chat.renamed") return { ...state, title: event.title };
  if (event.type === "chat.agentChosen")
    return { ...state, agent: event.agent };
  if (event.type === "turn.queued") return queueTurn(state, event);
  const index = lastIndexWhere(
    state.turns,
    (turn) => turn.turnId === event.turnId,
  );
  const turn = state.turns[index];
  if (turn === undefined) return state;
  const next = reduceTurn(turn, event);
  if (next === turn) return state;
  return { ...state, turns: replaceAt(state.turns, index, next) };
}

export function foldChat(
  chatId: string,
  events: Iterable<ChatEvent>,
): ChatState {
  let state = emptyChat(chatId);
  for (const event of events) state = reduceChat(state, event);
  return state;
}
