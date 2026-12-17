import type { ServerToRuntimeMessage } from "@conotes/protocol";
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
      | "comment.acted"
      | "file.result";
  }
>;

export function deliverToTurn(
  turns: ReadonlyMap<string, TurnRun>,
  message: TurnMessage,
  note: (chatId: string, text: string) => void,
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
    case "comment.acted":
      turns.get(message.turnId)?.commentActed(message);
      return;
    case "file.result": {
      const turn = turns.get(message.by.turnId);
      if (turn !== undefined) turn.fileResult(message);
      else if (message.result.kind === "rejected") {
        note(
          message.by.chatId,
          rejectionNote(message.path, message.result.reason),
        );
      }
      return;
    }
  }
}
