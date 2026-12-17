import { setTimeout as sleep } from "node:timers/promises";
import {
  apiErrorSchema,
  pairingStartedSchema,
  pairingStateSchema,
} from "@conotes/protocol";
import type { Connection } from "@conotes/protocol";
import { newKeyPair, serverOrigin } from "./connections";

interface Schema<T> {
  parse: (value: unknown) => T;
}

export interface PairingPrompt {
  link: string;
  code: string;
  expiresAt: string;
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
    throw new Error(
      error.success
        ? error.data.message
        : `The server answered ${response.status}`,
    );
  }
  return schema.parse(json);
}

export async function pair(
  server: string,
  name: string,
  show: (prompt: PairingPrompt) => void,
  pollMs = 1000,
  signal?: AbortSignal,
): Promise<Connection> {
  const origin = serverOrigin(server);
  const keys = newKeyPair();
  const started = await post(
    origin,
    "/api/pairing",
    { name, publicKey: keys.publicKey },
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
    if (state.state === "approved") {
      return {
        server: origin,
        runtimeId: state.runtimeId,
        token: state.token,
        workspaceId: state.workspaceId,
        workspaceName: state.workspaceName,
        owner: state.owner,
        ...keys,
      };
    }
    await sleep(pollMs, undefined, signal === undefined ? {} : { signal });
  }
}
