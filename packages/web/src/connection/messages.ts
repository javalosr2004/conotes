import { z } from "zod";
import { protocolVersion, serverMessageSchema } from "@conotes/protocol";
import type { ClientMessage, ServerMessage } from "@conotes/protocol";
import { localServerMessageSchema } from "./localMessages";
import type { LocalClientMessage, LocalServerMessage } from "./localMessages";

type WithoutVersion<Message> = Message extends unknown
  ? Omit<Message, "v">
  : never;

export type OutgoingMessage = WithoutVersion<
  ClientMessage | LocalClientMessage
>;
export type IncomingMessage = ServerMessage | LocalServerMessage;

const incomingSchema = z.union([serverMessageSchema, localServerMessageSchema]);

export function encodeOutgoing(message: OutgoingMessage): string {
  return JSON.stringify({ v: protocolVersion, ...message });
}

export function parseIncoming(text: string): IncomingMessage | null {
  try {
    const result = incomingSchema.safeParse(JSON.parse(text));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
