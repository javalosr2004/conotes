import { createHash } from "node:crypto";
import type { ServerResponse } from "node:http";

export const remoteImagePath = "/remote-image";

const frameScript = `const image = document.querySelector("img");
const source = decodeURIComponent(location.hash.slice(1));
const tell = (size) => parent.postMessage({ conotesImage: size }, "*");
image.addEventListener("load", () => tell([image.naturalWidth, image.naturalHeight]));
image.addEventListener("error", () => tell(null));
if (/^https?:\\/\\//i.test(source)) image.src = source;
else tell(null);`;

const frameStyle =
  "html,body{margin:0;background:transparent}img{display:block;width:100%;height:auto}";

const frame = `<!doctype html><meta charset="utf-8"><style>${frameStyle}</style><img alt=""><script>${frameScript}</script>`;

function sourceHash(source: string): string {
  return `'sha256-${createHash("sha256").update(source).digest("base64")}'`;
}

export function remoteImagePolicy(): string {
  return [
    "sandbox allow-scripts",
    "default-src 'none'",
    "img-src https: http:",
    `style-src ${sourceHash(frameStyle)}`,
    `script-src ${sourceHash(frameScript)}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join("; ");
}

export function respondWithRemoteImageFrame(response: ServerResponse): void {
  response.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-cache",
    "Content-Security-Policy": remoteImagePolicy(),
    "Referrer-Policy": "no-referrer",
  });
  response.end(frame);
}
