import { open, realpath } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { workspacePathSchema } from "@conotes/protocol";

const text = "text/plain; charset=utf-8";

const contentTypes: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".pdf": "application/pdf",
  ".json": "application/json; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".txt": text,
  ".log": text,
  ".tsv": text,
  ".jsonl": text,
  ".yml": text,
  ".yaml": text,
  ".toml": text,
  ".xml": text,
  ".py": text,
  ".js": text,
  ".mjs": text,
  ".ts": text,
  ".tsx": text,
  ".jsx": text,
  ".css": text,
  ".sh": text,
  ".rb": text,
  ".go": text,
  ".rs": text,
  ".sql": text,
};

export function workspaceContentType(path: string): string {
  const extension = extname(path).toLowerCase();
  if (extension === "") return text;
  return contentTypes[extension] ?? "application/octet-stream";
}

function requestedPath(pathname: string): string | null {
  let path: string;
  try {
    path = pathname
      .slice("/files/".length)
      .split("/")
      .map((part) => decodeURIComponent(part))
      .join("/");
  } catch {
    return null;
  }
  const valid = workspacePathSchema.safeParse(path);
  if (!valid.success) return null;
  return path.split("/").some((part) => part.startsWith(".")) ? null : path;
}

async function openInside(
  root: string,
  path: string,
): Promise<{ handle: FileHandle; size: number } | null> {
  try {
    const realRoot = await realpath(root);
    const target = await realpath(join(realRoot, path));
    if (!target.startsWith(realRoot + sep)) return null;
    const handle = await open(target);
    const info = await handle.stat();
    if (info.isFile()) return { handle, size: info.size };
    await handle.close();
    return null;
  } catch {
    return null;
  }
}

export async function respondWithWorkspaceFile(
  root: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  const path = requestedPath(pathname);
  const file = path === null ? null : await openInside(root, path);
  if (path === null || file === null) {
    response.writeHead(404, { "Content-Type": text }).end("Not found");
    return;
  }
  response.writeHead(200, {
    "Content-Type": workspaceContentType(path),
    "Content-Length": file.size,
    "Cache-Control": "no-cache",
    "Content-Security-Policy": "sandbox",
    "X-Content-Type-Options": "nosniff",
  });
  if (request.method === "HEAD") {
    await file.handle.close();
    response.end();
    return;
  }
  await pipeline(file.handle.createReadStream(), response);
}
