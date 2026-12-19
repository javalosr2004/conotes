import { foldChat, reduceChat } from "@conotes/core";
import type { ChatState } from "@conotes/core";
import type {
  AgentChoice,
  ChatContext,
  ChatSummary,
  RuntimeSummary,
  ServerMessage,
  Thread,
} from "@conotes/protocol";

export interface PendingSend {
  chatId: string;
  turnId: string;
  text: string;
  context: ChatContext | null;
  create: AgentChoice | null;
  failed: string | null;
}

export type UndoRefusal = Omit<
  Extract<ServerMessage, { type: "undo.refused" }>,
  "type" | "v"
>;

export interface AgentsState {
  runtimes: ReadonlyMap<string, RuntimeSummary>;
  chats: ReadonlyMap<string, ChatSummary>;
  open: ReadonlyMap<string, ChatState>;
  opened: readonly string[];
  pending: readonly PendingSend[];
  refusals: readonly UndoRefusal[];
}

export const noAgents: AgentsState = {
  runtimes: new Map(),
  chats: new Map(),
  open: new Map(),
  opened: [],
  pending: [],
  refusals: [],
};

export const openChatLimit = 6;

function without<Value>(
  map: ReadonlyMap<string, Value>,
  key: string,
): ReadonlyMap<string, Value> {
  if (!map.has(key)) return map;
  const next = new Map(map);
  next.delete(key);
  return next;
}

function withEntry<Value>(
  map: ReadonlyMap<string, Value>,
  key: string,
  value: Value,
): ReadonlyMap<string, Value> {
  return new Map(map).set(key, value);
}

function hasTurn(chat: ChatState | undefined, turnId: string): boolean {
  return chat?.turns.some((turn) => turn.turnId === turnId) ?? false;
}

function settlePending(state: AgentsState, chatId: string): AgentsState {
  const chat = state.open.get(chatId);
  const pending = state.pending.filter(
    (send) => send.chatId !== chatId || !hasTurn(chat, send.turnId),
  );
  return pending.length === state.pending.length
    ? state
    : { ...state, pending };
}

function failSends(
  state: AgentsState,
  failed: (send: PendingSend) => boolean,
  reason: string,
): AgentsState {
  return {
    ...state,
    pending: state.pending.map((send) =>
      failed(send) ? { ...send, failed: reason } : send,
    ),
  };
}

function receiveEvent(
  state: AgentsState,
  message: Extract<ServerMessage, { type: "chat.event" }>,
): AgentsState {
  const current = state.open.get(message.chatId);
  if (current === undefined) return state;
  const next = reduceChat(current, message.event);
  if (next === current) return state;
  const opened = {
    ...state,
    open: withEntry(state.open, message.chatId, next),
  };
  const { event } = message;
  if (event.type === "turn.undone") {
    return {
      ...opened,
      refusals: opened.refusals.filter(
        (refusal) => refusal.turnId !== event.turnId,
      ),
    };
  }
  return event.type === "turn.queued"
    ? settlePending(opened, message.chatId)
    : opened;
}

function removeChat(state: AgentsState, chatId: string): AgentsState {
  return {
    ...state,
    chats: without(state.chats, chatId),
    open: without(state.open, chatId),
    opened: state.opened.filter((id) => id !== chatId),
    pending: state.pending.filter((send) => send.chatId !== chatId),
  };
}

function receiveError(
  state: AgentsState,
  message: Extract<ServerMessage, { type: "error" }>,
): AgentsState {
  const { id, request } = message;
  if (id === undefined) return state;
  if (request === "chat.send") {
    return failSends(state, (send) => send.turnId === id, message.message);
  }
  if (request === "chat.create") {
    return failSends(state, (send) => send.chatId === id, message.message);
  }
  return state;
}

function refuse(
  state: AgentsState,
  message: Extract<ServerMessage, { type: "undo.refused" }>,
): AgentsState {
  const refusal: UndoRefusal = {
    chatId: message.chatId,
    turnId: message.turnId,
    editId: message.editId,
    request: message.request,
    reason: message.reason,
    paths: message.paths,
  };
  const others = state.refusals.filter(
    (item) => item.turnId !== refusal.turnId || item.editId !== refusal.editId,
  );
  return { ...state, refusals: [...others, refusal] };
}

export function panelChats(
  chats: ReadonlyMap<string, ChatSummary>,
): ChatSummary[] {
  return [...chats.values()].filter((chat) => chat.thread === undefined);
}

export function threadChats(
  chats: ReadonlyMap<string, ChatSummary>,
  threadId: string,
  comments: Thread["comments"],
): ChatSummary[] {
  const asked = new Set(comments.map(({ sentTo }) => sentTo?.chatId));
  return [...chats.values()].filter(
    (chat) => chat.thread?.threadId === threadId || asked.has(chat.id),
  );
}

export function reduceAgents(
  state: AgentsState,
  message: ServerMessage,
): AgentsState {
  if (message.type === "runtimes.listed") {
    const runtimes = new Map(message.runtimes.map((item) => [item.id, item]));
    return { ...state, runtimes };
  }
  if (message.type === "runtime.changed") {
    const { runtime } = message;
    return {
      ...state,
      runtimes: withEntry(state.runtimes, runtime.id, runtime),
    };
  }
  if (message.type === "chats.listed") {
    const chats = new Map(message.chats.map((chat) => [chat.id, chat]));
    return { ...state, chats };
  }
  if (message.type === "chat.changed") {
    return {
      ...state,
      chats: withEntry(state.chats, message.chat.id, message.chat),
    };
  }
  if (message.type === "chat.removed") return removeChat(state, message.chatId);
  if (message.type === "chat.opened") {
    const chat = foldChat(message.chatId, message.events);
    const open = withEntry(state.open, message.chatId, chat);
    return settlePending({ ...state, open }, message.chatId);
  }
  if (message.type === "chat.event") return receiveEvent(state, message);
  if (message.type === "undo.refused") return refuse(state, message);
  if (message.type === "error") return receiveError(state, message);
  return state;
}

export function openedChats(
  opened: readonly string[],
  chatId: string,
): { opened: string[]; closed: string[] } {
  const next = [chatId, ...opened.filter((id) => id !== chatId)];
  return {
    opened: next.slice(0, openChatLimit),
    closed: next.slice(openChatLimit),
  };
}
