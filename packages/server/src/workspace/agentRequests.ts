import type { ClientMessage, RuntimeToServerMessage } from "@conotes/protocol";

type AgentRequest = Extract<
  ClientMessage,
  {
    type:
      | `chat.${string}`
      | "edit.moveToChat"
      | "permission.answer"
      | "question.answer"
      | "comment.create"
      | "comment.reply"
      | "thread.resolve"
      | "runtime.configure";
  }
>;

type FileReport = Extract<
  RuntimeToServerMessage,
  { type: "file.changed" | "file.moved" | "file.removed" }
>;

const agentRequestTypes = new Set<string>([
  "edit.moveToChat",
  "permission.answer",
  "question.answer",
  "comment.create",
  "comment.reply",
  "thread.resolve",
  "runtime.configure",
]);

export function isAgentRequest(
  message: ClientMessage,
): message is AgentRequest {
  return (
    message.type.startsWith("chat.") || agentRequestTypes.has(message.type)
  );
}

export function isFileReport(
  message: RuntimeToServerMessage,
): message is FileReport {
  return message.type.startsWith("file.");
}
