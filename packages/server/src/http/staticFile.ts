import { open } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { pipeline } from "node:stream/promises";

export function refuseWrites(
  request: IncomingMessage,
  response: ServerResponse,
): boolean {
  if (request.method === "GET" || request.method === "HEAD") return false;
  response.writeHead(405, { Allow: "GET, HEAD" }).end();
  return true;
}

export function notFound(response: ServerResponse): void {
  response
    .writeHead(404, { "Content-Type": "text/plain; charset=utf-8" })
    .end("Not found");
}

export async function sendFile(
  request: IncomingMessage,
  response: ServerResponse,
  path: string,
  headers: Record<string, string>,
): Promise<void> {
  const handle = await open(path).catch(() => null);
  const info = await handle?.stat().catch(() => null);
  if (handle === null || info?.isFile() !== true) {
    await handle?.close();
    notFound(response);
    return;
  }
  response.writeHead(200, {
    ...headers,
    "Content-Length": info.size,
    "X-Content-Type-Options": "nosniff",
  });
  if (request.method === "HEAD") {
    await handle.close();
    response.end();
    return;
  }
  await pipeline(handle.createReadStream(), response);
}
