import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { notFound } from "./staticFile";

const heightReporter = `<script>(() => {
  const root = document.documentElement;
  const report = () => parent.postMessage({ conotesHeight: Math.ceil(root.getBoundingClientRect().height) }, "*");
  new ResizeObserver(report).observe(root);
  addEventListener("load", report);
})();</script>`;

export function wantsEmbedding(request: IncomingMessage): boolean {
  return new URL(request.url ?? "/", "http://localhost").searchParams.has(
    "embed",
  );
}

export async function sendEmbeddedArtifact(
  request: IncomingMessage,
  response: ServerResponse,
  path: string,
  headers: Record<string, string>,
): Promise<void> {
  const html = await readFile(path).catch(() => null);
  if (html === null) {
    notFound(response);
    return;
  }
  const body = Buffer.concat([html, Buffer.from(`\n${heightReporter}\n`)]);
  response.writeHead(200, {
    ...headers,
    "Content-Length": body.length,
    "X-Content-Type-Options": "nosniff",
  });
  response.end(request.method === "HEAD" ? undefined : body);
}
