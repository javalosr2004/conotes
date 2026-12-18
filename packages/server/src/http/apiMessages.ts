import type { IncomingMessage, ServerResponse } from "node:http";
import type { ApiError } from "@conotes/protocol";

interface Schema<T> {
  safeParse: (
    value: unknown,
  ) => { success: true; data: T } | { success: false };
}

const maxBodyBytes = 64 * 1024;

const statusOf: Record<ApiError["code"], number> = {
  "bad-request": 400,
  "signed-out": 401,
  "wrong-password": 401,
  forbidden: 403,
  "not-found": 404,
  conflict: 409,
  expired: 410,
  "rate-limited": 429,
};

export class ApiRefusal extends Error {
  constructor(
    readonly code: ApiError["code"],
    message: string,
  ) {
    super(message);
  }
}

export function isLocalHost(host: string | undefined): boolean {
  const name = (host ?? "").replace(/:\d+$/, "");
  return ["localhost", "127.0.0.1", "[::1]"].includes(name);
}

export function sameOrigin(request: IncomingMessage): boolean {
  const origin = request.headers.origin;
  if (origin === undefined) return true;
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

export function readCookie(
  request: IncomingMessage,
  name: string,
): string | null {
  for (const part of (request.headers.cookie ?? "").split(";")) {
    const [key, ...value] = part.trim().split("=");
    if (key === name) return value.join("=");
  }
  return null;
}

export function cookieHeader(
  request: IncomingMessage,
  name: string,
  value: string | null,
  maxAgeSeconds: number,
): string {
  const secure = isLocalHost(request.headers.host) ? "" : "; Secure";
  return value === null
    ? `${name}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`
    : `${name}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${String(maxAgeSeconds)}${secure}`;
}

export async function readJson<T>(
  request: IncomingMessage,
  schema: Schema<T>,
  limit = maxBodyBytes,
): Promise<T> {
  if (!sameOrigin(request)) {
    throw new ApiRefusal("forbidden", "Requests must come from this site");
  }
  const type = request.headers["content-type"] ?? "";
  if (!type.toLowerCase().startsWith("application/json")) {
    throw new ApiRefusal("bad-request", "Send JSON");
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    if (!Buffer.isBuffer(chunk)) continue;
    size += chunk.length;
    if (size > limit) {
      throw new ApiRefusal("bad-request", "That request is too large");
    }
    chunks.push(chunk);
  }
  let json: unknown;
  try {
    json = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new ApiRefusal("bad-request", "Send JSON");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new ApiRefusal("bad-request", "Check the details and try again");
  }
  return parsed.data;
}

export function sendJson(
  response: ServerResponse,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  response
    .writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...headers,
    })
    .end(JSON.stringify(body));
}

export function sendRefusal(
  response: ServerResponse,
  refusal: ApiRefusal,
): void {
  const body: ApiError = { code: refusal.code, message: refusal.message };
  response
    .writeHead(statusOf[refusal.code], {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    })
    .end(JSON.stringify(body));
}
