import { sealSecret } from "@conotes/core";
import type {
  AgentChoice,
  ChatContext,
  RuntimeChange,
  RuntimeSummary,
  ServerMessage,
  SignInValues,
} from "@conotes/protocol";
import type { OutgoingMessage } from "../connection/messages";
import { createStore } from "../state/store";
import type { Store } from "../state/store";
import { noAgents, openedChats, reduceAgents } from "./agentsState";
import type { AgentsState } from "./agentsState";

export interface AgentsTransport {
  send: (message: OutgoingMessage) => void;
  newId: () => string;
}

export interface Agents {
  state: Store<AgentsState>;
  receive: (message: ServerMessage) => void;
  resync: () => void;
  open: (chatId: string) => void;
  start: (
    agent: AgentChoice,
    text: string,
    context: ChatContext | null,
    chatId?: string,
  ) => string;
  send: (chatId: string, text: string, context: ChatContext | null) => void;
  retry: (turnId: string) => void;
  dismiss: (turnId: string) => void;
  cancel: (chatId: string, turnId: string) => void;
  rename: (chatId: string, title: string) => void;
  remove: (chatId: string) => void;
  setAgent: (chatId: string, agent: AgentChoice) => void;
  undo: (chatId: string, turnId: string, editId: string | null) => void;
  moveToChat: (chatId: string, turnId: string, editId: string) => void;
  answerPermission: (
    chatId: string,
    turnId: string,
    requestId: string,
    optionId: string,
  ) => void;
  answerQuestion: (
    chatId: string,
    turnId: string,
    questionId: string,
    answer: string,
  ) => void;
  dismissRefusal: (turnId: string, editId: string | null) => void;
  configure: (runtimeId: string, change: RuntimeChange) => void;
  askOptions: (runtimeId: string, agent: string) => void;
  forget: (runtimeId: string) => void;
  signIn: (runtimeId: string, agent: string, methodId: string) => void;
  answerSignIn: (
    runtime: Pick<RuntimeSummary, "id" | "publicKey">,
    agent: string,
    requestId: string,
    values: SignInValues,
  ) => Promise<void>;
  cancelSignIn: (runtimeId: string, agent: string) => void;
}

export function createAgents(transport: AgentsTransport): Agents {
  const state = createStore<AgentsState>(noAgents);
  const { send } = transport;
  const asked = new Set<string>();

  const sendTurn = (turnId: string): void => {
    const current = state.get();
    const pending = current.pending.find((item) => item.turnId === turnId);
    if (pending === undefined) return;
    if (pending.create !== null && !current.chats.has(pending.chatId)) {
      send({
        type: "chat.create",
        chatId: pending.chatId,
        agent: pending.create,
      });
    }
    send({
      type: "chat.send",
      chatId: pending.chatId,
      turnId,
      text: pending.text,
      context: pending.context,
    });
  };

  const open = (chatId: string): void => {
    const current = state.get();
    if (current.opened[0] === chatId) return;
    const { opened, closed } = openedChats(current.opened, chatId);
    if (!current.opened.includes(chatId)) send({ type: "chat.open", chatId });
    for (const id of closed) send({ type: "chat.close", chatId: id });
    state.update((agents) => {
      const kept = new Map(agents.open);
      for (const id of closed) kept.delete(id);
      return { ...agents, opened, open: kept };
    });
  };

  const queue = (
    chatId: string,
    text: string,
    context: ChatContext | null,
    create: AgentChoice | null,
  ): void => {
    const turnId = transport.newId();
    const pending = { chatId, turnId, text, context, create, failed: null };
    state.update((agents) => ({
      ...agents,
      pending: [...agents.pending, pending],
    }));
    sendTurn(turnId);
  };

  const clearRefusal = (turnId: string, editId: string | null): void => {
    state.update((agents) => ({
      ...agents,
      refusals: agents.refusals.filter(
        (item) => item.turnId !== turnId || item.editId !== editId,
      ),
    }));
  };

  return {
    state,
    receive: (message) => {
      state.update((agents) => reduceAgents(agents, message));
    },
    resync: () => {
      const current = state.get();
      for (const chatId of current.opened.toReversed()) {
        send({ type: "chat.open", chatId });
      }
      for (const pending of current.pending) {
        if (pending.failed === null) sendTurn(pending.turnId);
      }
    },
    open,
    start: (agent, text, context, chatId = transport.newId()) => {
      queue(chatId, text, context, agent);
      open(chatId);
      return chatId;
    },
    send: (chatId, text, context) => {
      queue(chatId, text, context, null);
    },
    retry: (turnId) => {
      state.update((agents) => ({
        ...agents,
        pending: agents.pending.map((item) =>
          item.turnId === turnId ? { ...item, failed: null } : item,
        ),
      }));
      sendTurn(turnId);
    },
    dismiss: (turnId) => {
      state.update((agents) => ({
        ...agents,
        pending: agents.pending.filter((item) => item.turnId !== turnId),
      }));
    },
    cancel: (chatId, turnId) => {
      send({ type: "chat.cancel", chatId, turnId });
    },
    rename: (chatId, title) => {
      send({ type: "chat.rename", chatId, title });
    },
    remove: (chatId) => {
      send({ type: "chat.delete", chatId });
    },
    setAgent: (chatId, agent) => {
      send({ type: "chat.setAgent", chatId, agent });
    },
    undo: (chatId, turnId, editId) => {
      clearRefusal(turnId, editId);
      send({ type: "chat.undo", chatId, turnId, editId });
    },
    moveToChat: (chatId, turnId, editId) => {
      clearRefusal(turnId, editId);
      send({ type: "edit.moveToChat", chatId, turnId, editId });
    },
    answerPermission: (chatId, turnId, requestId, optionId) => {
      send({ type: "permission.answer", chatId, turnId, requestId, optionId });
    },
    answerQuestion: (chatId, turnId, questionId, answer) => {
      send({ type: "question.answer", chatId, turnId, questionId, answer });
    },
    dismissRefusal: clearRefusal,
    configure: (runtimeId, change) => {
      send({ type: "runtime.configure", runtimeId, change });
    },
    askOptions: (runtimeId, agent) => {
      const key = JSON.stringify([runtimeId, agent]);
      if (asked.has(key)) return;
      asked.add(key);
      send({
        type: "runtime.configure",
        runtimeId,
        change: { kind: "agent.options", agent },
      });
    },
    forget: (runtimeId) => {
      send({ type: "runtime.forget", runtimeId });
    },
    signIn: (runtimeId, agent, methodId) => {
      send({ type: "agent.signIn", runtimeId, agent, methodId });
    },
    answerSignIn: async (runtime, agent, requestId, values) => {
      const sealed = await sealSecret(
        runtime.publicKey,
        runtime.id,
        requestId,
        JSON.stringify(values),
      );
      send({
        type: "agent.signInSecret",
        runtimeId: runtime.id,
        agent,
        requestId,
        sealed,
      });
    },
    cancelSignIn: (runtimeId, agent) => {
      send({ type: "agent.signInCancel", runtimeId, agent });
    },
  };
}
