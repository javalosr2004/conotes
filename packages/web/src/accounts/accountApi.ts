import { apiErrorSchema, sessionSchema } from "@conotes/protocol";
import type { ApiError, Session } from "@conotes/protocol";
import { claimLocalKey, localKey } from "./localKey";

interface Schema<T> {
  safeParse: (
    value: unknown,
  ) => { success: true; data: T } | { success: false };
}

export type Answer<T> = { ok: true; value: T } | { ok: false; error: ApiError };

const unreachable: ApiError = {
  code: "bad-request",
  message: "Could not reach the server. Check your connection and try again",
};

export function askServer<T>(
  path: string,
  body: unknown,
  schema: Schema<T>,
): Promise<Answer<T>> {
  return body === undefined
    ? ask(path, { method: "GET" }, schema)
    : ask(
        path,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
        schema,
      );
}

export function sendFile<T>(
  path: string,
  file: Blob,
  schema: Schema<T>,
): Promise<Answer<T>> {
  return ask(path, { method: "POST", body: file }, schema);
}

async function ask<T>(
  path: string,
  request: {
    method: string;
    headers?: Record<string, string>;
    body?: BodyInit;
  },
  schema: Schema<T>,
): Promise<Answer<T>> {
  const key = localKey();
  try {
    const response = await fetch(path, {
      ...request,
      credentials: "same-origin",
      headers: {
        ...(key === null ? {} : { "X-CoNotes-Key": key }),
        ...request.headers,
      },
    });
    const json: unknown = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = apiErrorSchema.safeParse(json);
      return { ok: false, error: error.success ? error.data : unreachable };
    }
    const parsed = schema.safeParse(json);
    return parsed.success
      ? { ok: true, value: parsed.data }
      : { ok: false, error: unreachable };
  } catch {
    return { ok: false, error: unreachable };
  }
}

export async function readSession(): Promise<Session | null> {
  const answer = await askServer("/api/session", undefined, sessionSchema);
  if (!answer.ok) return null;
  if (answer.value.kind === "local") await claimLocalKey();
  return answer.value;
}

export const anything: Schema<object> = {
  safeParse: (value) =>
    typeof value === "object" && value !== null
      ? { success: true, data: value }
      : { success: false },
};
