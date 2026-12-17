import type { IncomingMessage, ServerResponse } from "node:http";
import { webhookPayloadLimit } from "@conotes/protocol";
import type { RateLimit } from "../accounts/rateLimit";
import type { HookResult } from "../jobs/jobs";
import type { WorkspaceHost } from "../workspace/workspaceHost";

const idPattern = /^[0-9a-f-]{36}$/;

type Reply = HookResult | "wrong-method" | "too-large" | "not-text" | "limited";

const replies: Record<Reply, [number, string]> = {
  queued: [202, "The job will run"],
  "not-found": [404, "No such webhook"],
  paused: [409, "This job is paused"],
  busy: [429, "This job has too many runs waiting"],
  "wrong-method": [405, "Send a POST request"],
  "too-large": [413, "The payload is larger than 64 KiB"],
  "not-text": [415, "Send text, such as JSON"],
  limited: [429, "Too many tries. Wait a minute"],
};

type Payload = { text: string } | { refused: "too-large" | "not-text" };

async function readPayload(request: IncomingMessage): Promise<Payload> {
  if (Number(request.headers["content-length"] ?? 0) > webhookPayloadLimit) {
    return { refused: "too-large" };
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    if (!Buffer.isBuffer(chunk)) continue;
    size += chunk.length;
    if (size > webhookPayloadLimit) return { refused: "too-large" };
    chunks.push(chunk);
  }
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    return { text: decoder.decode(Buffer.concat(chunks)) };
  } catch {
    return { refused: "not-text" };
  }
}

async function hookReply(
  request: IncomingMessage,
  pathname: string,
  open: (workspaceId: string) => Promise<WorkspaceHost | null>,
): Promise<Reply> {
  const [, , workspaceId = "", jobId = "", token = "", ...rest] =
    pathname.split("/");
  if (request.method !== "POST") return "wrong-method";
  if (!idPattern.test(workspaceId) || !idPattern.test(jobId) || rest.length) {
    return "not-found";
  }
  const payload = await readPayload(request);
  if ("refused" in payload) return payload.refused;
  const host = await open(workspaceId);
  return host === null
    ? "not-found"
    : host.agents.jobs.hook(jobId, token, payload.text);
}

export async function answerWebhook(
  request: IncomingMessage,
  response: ServerResponse,
  pathname: string,
  options: {
    open: (workspaceId: string) => Promise<WorkspaceHost | null>;
    failures: RateLimit;
    client: string;
  },
): Promise<void> {
  const allowed = options.failures.allow(options.client);
  const reply = allowed
    ? await hookReply(request, pathname, options.open)
    : "limited";
  if (reply === "queued") options.failures.forgive(options.client);
  const [status, message] = replies[reply];
  response
    .writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...(status === 405 ? { Allow: "POST" } : {}),
      ...(status === 429 ? { "Retry-After": "60" } : {}),
    })
    .end(JSON.stringify({ message }));
}
