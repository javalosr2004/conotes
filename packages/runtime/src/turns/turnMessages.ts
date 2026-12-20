import type { ServerToRuntimeMessage } from "@conotes/protocol";
import type { ChatSessions } from "./chatSessions";
import { rejectionNote } from "./turnRun";
import type { TurnRun } from "./turnRun";

export type TurnMessage = Extract<
  ServerToRuntimeMessage,
  {
    type:
      | "permission.answer"
      | "question.answer"
      | "edit.opened"
      | "edit.refused"
      | "tool.result"
      | "file.result"
      | "turn.plugins"
      | "turn.postsReply";
  }
>;

export function deliverToTurn(
  turns: ReadonlyMap<string, TurnRun>,
  message: TurnMessage,
  chats: ChatSessions,
): void {
  switch (message.type) {
    case "permission.answer":
      turns
        .get(message.turnId)
        ?.answerPermission(message.requestId, message.optionId);
      return;
    case "question.answer":
      turns
        .get(message.turnId)
        ?.answerQuestion(message.questionId, message.answer);
      return;
    case "edit.opened":
      turns.get(message.turnId)?.longEdit.opened(message.editId, null);
      return;
    case "edit.refused":
      turns.get(message.turnId)?.longEdit.opened(message.editId, message.error);
      return;
    case "tool.result":
      turns.get(message.turnId)?.serverToolResult(message);
      return;
    case "file.result": {
      const turn = turns.get(message.by.turnId);
      if (turn !== undefined) turn.fileResult(message);
      else if (message.result.kind === "rejected") {
        chats
          .of(message.by.chatId)
          .notes.push(rejectionNote(message.path, message.result.reason));
      }
      return;
    }
    case "turn.plugins":
      chats.of(message.chatId).plugins = message.plugins;
      return;
    case "turn.postsReply":
      chats.of(message.chatId).replyIsPosted = true;
      return;
  }
}
