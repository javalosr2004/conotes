import { setTimeout as sleep } from "node:timers/promises";
import {
  apiErrorSchema,
  pairingStartedSchema,
  pairingStateSchema,
} from "@conotes/protocol";
import type {
  ApiError,
  Connection,
  PairingStartRequest,
  PairingState,
} from "@conotes/protocol";
import { newKeyPair, serverOrigin } from "./connections";

interface Schema<T> {
  parse: (value: unknown) => T;
}

export interface PairingPrompt {
  link: string;
  code: string;
  expiresAt: string;
}

export class PairingRefused extends Error {
  readonly code: ApiError["code"];

  constructor(refusal: ApiError) {
    super(refusal.message);
    this.code = refusal.code;
  }
}

async function post<T>(
  server: string,
  path: string,
  body: unknown,
  schema: Schema<T>,
  signal: AbortSignal | undefined,
): Promise<T> {
  const response = await fetch(`${server}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    ...(signal === undefined ? {} : { signal }),
  });
  const json: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = apiErrorSchema.safeParse(json);
    if (error.success) throw new PairingRefused(error.data);
    throw new Error(`The server answered ${response.status}`);
  }
  return schema.parse(json);
}

type Approved = Exclude<PairingState, { state: "waiting" | "expired" }>;

export async function askApproval(
  origin: string,
  request: PairingStartRequest,
  show: (prompt: PairingPrompt) => void,
  pollMs = 1000,
  signal?: AbortSignal,
): Promise<Approved> {
  const started = await post(
    origin,
    "/api/pairing",
    request,
    pairingStartedSchema,
    signal,
  );
  show({
    link: `${origin}/pair#${started.code}`,
    code: started.code,
    expiresAt: started.expiresAt,
  });
  for (;;) {
    const state = await post(
      origin,
      "/api/pairing/state",
      { token: started.pairingId },
      pairingStateSchema,
      signal,
    );
    if (state.state === "expired") {
      throw new Error("The pairing code expired");
    }
    if (state.state !== "waiting") return state;
    await sleep(pollMs, undefined, signal === undefined ? {} : { signal });
  }
}

export async function pair(
  server: string,
  name: string,
  show: (prompt: PairingPrompt) => void,
  pollMs?: number,
  signal?: AbortSignal,
): Promise<Connection> {
  const origin = serverOrigin(server);
  const keys = newKeyPair();
  const approved = await askApproval(
    origin,
    { name, publicKey: keys.publicKey },
    show,
    pollMs,
    signal,
  );
  if (approved.state !== "approved") {
    throw new Error("The server answered for another request");
  }
  return {
    server: origin,
    runtimeId: approved.runtimeId,
    token: approved.token,
    workspaceId: approved.workspaceId,
    workspaceName: approved.workspaceName,
    owner: approved.owner,
    ...keys,
  };
}
