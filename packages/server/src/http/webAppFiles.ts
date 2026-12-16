import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { notFound, refuseWrites, sendFile } from "./staticFile";

const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".json": "application/json",
};

async function isFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

async function fileForRequest(
  webAppFolder: string,
  pathname: string,
): Promise<string | null> {
  const target = resolve(webAppFolder, `.${decodeURIComponent(pathname)}`);
  if (target !== webAppFolder && !target.startsWith(webAppFolder + sep)) {
    return null;
  }
  if (await isFile(target)) return target;
  if (extname(target) === "") return join(webAppFolder, "index.html");
  return null;
}

export async function respondWithWebApp(
  webAppFolder: string,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  if (refuseWrites(request, response)) return;
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  const file = await fileForRequest(webAppFolder, pathname);
  if (file === null) {
    notFound(response);
    return;
  }
  await sendFile(request, response, file, {
    "Content-Type": contentTypes[extname(file)] ?? "application/octet-stream",
    "Cache-Control": file.startsWith(join(webAppFolder, "assets") + sep)
      ? "public, max-age=31536000, immutable"
      : "no-cache",
  });
}
