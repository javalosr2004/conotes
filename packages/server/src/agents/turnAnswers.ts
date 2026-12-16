import type { ClientMessage } from "@conotes/protocol";
import { now } from "../chats/chatBook";
import type { Subscriber } from "../sync/livePages";
import { RequestError } from "../workspace/requestError";
import type { AgentContext, RunningTurn } from "./agentContext";

type Answer = Extract<
  ClientMessage,
  { type: "permission.answer" | "question.answer" }
>;

export async function answerTurn(
  context: AgentContext,
  turn: RunningTurn | null,
  listener: Subscriber,
  message: Answer,
): Promise<void> {
  const state = context.chats.liveTurn(message.chatId, message.turnId);
  if (turn === null || state === null) {
    throw new RequestError("not-found", "That turn is not running");
  }
  if (turn.startedBy.userId !== listener.userId) {
    throw new RequestError(
      "forbidden",
      "Only the person who started the turn can answer",
    );
  }
  if (message.type === "permission.answer") {
    const part = state.parts.find(
      (item) =>
        item.kind === "permission" && item.requestId === message.requestId,
    );
    if (part?.kind !== "permission" || part.status !== "waiting") {
      throw new RequestError("not-found", "That question was already answered");
    }
    if (!part.options.some((option) => option.optionId === message.optionId)) {
      throw new RequestError("bad-message", "That is not one of the options");
    }
    await context.chats.append(turn.chatId, {
      type: "permission.answered",
      turnId: turn.turnId,
      at: now(),
      requestId: message.requestId,
      optionId: message.optionId,
      answeredBy: listener.userId,
    });
  } else {
    const part = state.parts.find(
      (item) =>
        item.kind === "question" && item.questionId === message.questionId,
    );
    if (part?.kind !== "question" || part.status !== "waiting") {
      throw new RequestError("not-found", "That question was already answered");
    }
    await context.chats.append(turn.chatId, {
      type: "question.answered",
      turnId: turn.turnId,
      at: now(),
      questionId: message.questionId,
      answer: message.answer,
      answeredBy: listener.userId,
    });
  }
  context.runtimes.send(turn.runtimeId, message);
}
