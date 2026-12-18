import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { storageScript } from "./storageScript";
import { notFound } from "./staticFile";

const styles = Buffer.from(
  '<base target="_blank"><link rel="stylesheet" href="/mini-app.css">',
);

const themeScript = Buffer.from(`<script>
  const tokens = document.createElement("style");
  document.currentScript.before(tokens);
  document.documentElement.dataset.miniApp = "";
  document.documentElement.dataset.theme = matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
  addEventListener("message", ({ source, data }) => {
    if (source !== parent || !["dark", "light"].includes(data?.conotesTheme)) return;
    document.documentElement.dataset.theme = data.conotesTheme;
    tokens.textContent = ":root{" + Object.entries(data.tokens).map(([key, value]) => key + ":" + value).join(";") + "}";
  });
</script>`);

const heightReporter = `<script>(() => {
  const px = (element, ...names) => names.reduce((sum, name) => sum + (parseFloat(getComputedStyle(element)[name]) || 0), 0);
  const bottomOf = (node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().bottom;
    }
    if (!(node instanceof Element) || getComputedStyle(node).position === "fixed") return 0;
    return node.getBoundingClientRect().bottom + px(node, "marginBottom");
  };
  const observer = new ResizeObserver(() => report());
  const report = () => {
    const body = document.body;
    if (body === null) return;
    observer.observe(body);
    for (const child of body.children) observer.observe(child);
    const content = Math.max(0, ...Array.from(body.childNodes, bottomOf));
    const height = content + scrollY + px(body, "paddingBottom", "borderBottomWidth", "marginBottom");
    parent.postMessage({ conotesHeight: Math.ceil(height) }, "*");
  };
  addEventListener("load", report);
})();</script>`;

function headStart(html: Buffer): number {
  const opening = /^(?:\xef\xbb\xbf)?(?:\s|<!--.*?-->)*<!doctype[^>]*>/is;
  return opening.exec(html.toString("latin1"))?.[0].length ?? 0;
}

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
  const start = headStart(html);
  const body = Buffer.concat([
    html.subarray(0, start),
    styles,
    themeScript,
    storageScript,
    html.subarray(start),
    Buffer.from(`\n${heightReporter}\n`),
  ]);
  response.writeHead(200, {
    ...headers,
    "Content-Length": body.length,
    "X-Content-Type-Options": "nosniff",
  });
  response.end(request.method === "HEAD" ? undefined : body);
}
