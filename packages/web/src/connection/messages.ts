import { protocolVersion, serverMessageSchema } from "@conotes/protocol";
import type { ClientMessage, ServerMessage } from "@conotes/protocol";

type WithoutVersion<Message> = Message extends unknown
  ? Omit<Message, "v">
  : never;

export type OutgoingMessage = WithoutVersion<ClientMessage>;

export function encodeOutgoing(message: OutgoingMessage): string {
  return JSON.stringify({ v: protocolVersion, ...message });
}

export function parseIncoming(text: string): ServerMessage | null {
  try {
    const result = serverMessageSchema.safeParse(JSON.parse(text));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
