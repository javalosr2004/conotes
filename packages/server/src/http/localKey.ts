import { randomBytes, timingSafeEqual } from "node:crypto";
import { writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { readTextOrNull } from "../disk/files";

const cookieName = "conotes_key";
const fiveYears = 5 * 365 * 24 * 60 * 60;

export async function readOrCreateKey(path: string): Promise<string> {
  const existing = (await readTextOrNull(path))?.trim();
  if (existing) return existing;
  const key = randomBytes(24).toString("base64url");
  await writeFile(path, `${key}\n`, { mode: 0o600 });
  return key;
}

function sameKey(expected: string, given: string | null): boolean {
  if (given === null) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

function cookieKey(request: IncomingMessage): string | null {
  for (const part of (request.headers.cookie ?? "").split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === cookieName) return value.join("=");
  }
  return null;
}

export function hasKey(request: IncomingMessage, key: string): boolean {
  const origin = request.headers.origin;
  if (
    origin !== undefined &&
    origin !== `http://${request.headers.host ?? ""}`
  ) {
    return false;
  }
  return sameKey(key, cookieKey(request));
}

export function answerKeyLink(
  request: IncomingMessage,
  response: ServerResponse,
  key: string,
): boolean {
  const url = new URL(request.url ?? "/", "http://localhost");
  const given = url.searchParams.get("key");
  if (given === null) return false;
  if (!sameKey(key, given)) {
    response.writeHead(403, { "Content-Type": "text/plain" }).end("Wrong key");
    return true;
  }
  url.searchParams.delete("key");
  response
    .writeHead(302, {
      Location: url.pathname + url.search,
      "Set-Cookie": `${cookieName}=${key}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${fiveYears}`,
    })
    .end();
  return true;
}
