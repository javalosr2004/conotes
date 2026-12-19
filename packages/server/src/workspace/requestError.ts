import type { ServerMessage } from "@conotes/protocol";

export type ErrorCode = Extract<ServerMessage, { type: "error" }>["code"];

export class RequestError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export function needsTeam(): never {
  throw new RequestError("forbidden", "This needs a team server");
}
