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
import type { KeyPair } from "./connections";
import { computerHeader } from "../settings/runtimeKey";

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
  headers: Record<string, string> = {},
): Promise<T> {
  const response = await fetch(`${server}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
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
  home: string,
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
    await computerHeader(home, origin),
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

type Paired = Extract<PairingState, { state: "joined" }>["computers"][number];

function connectionOf(
  server: string,
  paired: Paired,
  keys: KeyPair,
): Connection {
  return {
    server,
    runtimeId: paired.runtimeId,
    token: paired.token,
    workspaceId: paired.workspaceId,
    workspaceName: paired.workspaceName,
    owner: paired.owner,
    ...keys,
  };
}

export async function pair(
  home: string,
  server: string,
  name: string,
  show: (prompt: PairingPrompt) => void,
  pollMs?: number,
  signal?: AbortSignal,
): Promise<Connection> {
  const origin = serverOrigin(server);
  const keys = newKeyPair();
  const approved = await askApproval(
    home,
    origin,
    { name, publicKey: keys.publicKey },
    show,
    pollMs,
    signal,
  );
  if (approved.state !== "approved") {
    throw new Error("The server answered for another request");
  }
  return connectionOf(origin, approved, keys);
}

export async function pairSeveral(
  home: string,
  origin: string,
  name: string,
  has: string[],
  show: (prompt: PairingPrompt) => void,
  pollMs: number | undefined,
  signal: AbortSignal,
): Promise<Connection[]> {
  const keys = newKeyPair();
  const request = { name, publicKey: keys.publicKey, joining: { has } };
  const approved = await askApproval(
    home,
    origin,
    request,
    show,
    pollMs,
    signal,
  ).catch(async (error: unknown) => {
    const older =
      error instanceof PairingRefused && error.code === "bad-request";
    if (!older) throw error;
    if (has.length > 0) {
      throw new Error(
        "That server runs an older CoNotes, which connects one workspace. Update it, then try again",
      );
    }
    return pair(home, origin, name, show, pollMs, signal);
  });
  if (!("state" in approved)) return [approved];
  if (approved.state !== "joined") {
    throw new Error("The server answered for another request");
  }
  return approved.computers.map((paired) => connectionOf(origin, paired, keys));
}
