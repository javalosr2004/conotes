import type { ClientMessage } from "@conotes/protocol";
import { isJobRequest } from "../jobs/jobs";
export type AgentRequest = Extract<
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
      | "mention.send"
      | "runtime.configure"
      | "agent.signIn"
      | "agent.signInSecret"
      | "agent.signInCancel"
      | "places.show"
      | "seen.mark"
      | `job.${string}`;
  }
>;

const agentRequestTypes = new Set<string>([
  "edit.moveToChat",
  "permission.answer",
  "question.answer",
  "comment.create",
  "comment.reply",
  "thread.resolve",
  "mention.send",
  "runtime.configure",
  "agent.signIn",
  "agent.signInSecret",
  "agent.signInCancel",
  "places.show",
  "seen.mark",
]);

export function isAgentRequest(
  message: ClientMessage,
): message is AgentRequest {
  return (
    message.type.startsWith("chat.") ||
    isJobRequest(message) ||
    agentRequestTypes.has(message.type)
  );
}
