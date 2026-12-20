import { realpath } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, isAbsolute, join, relative, sep } from "node:path";
import { workspacePathSchema } from "@conotes/protocol";
import { sendEmbeddedArtifact, wantsEmbedding } from "./embeddedArtifact";
import { notFound, refuseWrites, sendFile } from "./staticFile";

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

export function requestedPath(pathname: string, prefix: string): string | null {
  if (!pathname.startsWith(prefix)) return null;
  let path: string;
  try {
    path = pathname
      .slice(prefix.length)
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

async function fileInside(
  root: string,
  path: string,
  mayRead: (path: string) => boolean,
  exact: boolean,
): Promise<string | null> {
  try {
    const realRoot = await realpath(root);
    const target = await realpath(join(realRoot, path));
    if (exact && target !== join(realRoot, path)) return null;
    const inside = relative(realRoot, target);
    if (inside === "" || isAbsolute(inside)) return null;
    const parts = inside.split(sep);
    if (parts.some((part) => part.startsWith("."))) return null;
    return mayRead(parts.join("/")) ? target : null;
  } catch {
    return null;
  }
}

const miniAppPolicy = [
  "sandbox allow-scripts",
  "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:",
  "connect-src 'none'",
  "object-src 'none'",
  "frame-ancestors 'self'",
].join("; ");

function sandboxFor(path: string): string {
  const extension = extname(path).toLowerCase();
  return extension === ".html" || extension === ".htm"
    ? miniAppPolicy
    : "sandbox; frame-ancestors 'self'";
}

export async function respondWithWorkspaceFile(
  root: string,
  request: IncomingMessage,
  response: ServerResponse,
  prefix = "/files/",
  mayRead: (path: string) => boolean = () => true,
  exact = false,
): Promise<void> {
  if (refuseWrites(request, response)) return;
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  const path = requestedPath(pathname, prefix);
  const file =
    path === null ? null : await fileInside(root, path, mayRead, exact);
  if (path === null || file === null) {
    notFound(response);
    return;
  }
  const headers = {
    "Content-Type": workspaceContentType(path),
    "Cache-Control": exact ? "no-store" : "no-cache",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": sandboxFor(path),
  };
  if (/\.html?$/i.test(path) && wantsEmbedding(request)) {
    await sendEmbeddedArtifact(request, response, file, headers);
  } else {
    await sendFile(request, response, file, headers);
  }
}
