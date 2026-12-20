import assert from "node:assert/strict";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, test } from "node:test";
import { makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";
import { startServer } from "./startServer";
import { workspaceContentType } from "./workspaceFiles";
import { homeOf } from "../testing/homeOf";
import { claimLocalKey } from "../testing/localKey";
import { openLocalTab } from "../testing/socketTab";

const miniAppPolicy =
  "sandbox allow-scripts; default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; connect-src 'none'; object-src 'none'; frame-ancestors 'self'";

async function serving(): Promise<{
  url: string;
  bare: string;
  folder: string;
}> {
  const folder = await makeWorkspace({
    "Garden.md": "# Garden\n",
    "Garden/beds.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>",
    "Garden/photo.png": "png",
    "Garden/notes.py": "print('hi')",
    "Garden/chart.html": "<script>document.title = 'ran'</script>",
    "Garden/page.html": "<!-- mine -->\n<!DOCTYPE html>\n<p>Café</p>",
    ".env": "SECRET=1",
  });
  const outside = await makeWorkspace({ "secret.txt": "outside" });
  await symlink(join(outside, "secret.txt"), join(folder, "link.txt"));
  await symlink(join(folder, ".conotes"), join(folder, "state"));
  await symlink(join(folder, ".env"), join(folder, "env.txt"));
  await mkdir(join(folder, "web"));
  await writeFile(join(folder, "web", "index.html"), "<!doctype html>");
  const host = await WorkspaceHost.open(folder);
  const server = await startServer({
    webAppFolder: join(folder, "web"),
    host: "127.0.0.1",
    port: 0,
    home: homeOf([host]),
    key: "files-test-key-0123456789",
  });
  after(async () => {
    await server.close();
    await host.close();
  });
  const tab = await openLocalTab(server.url, await claimLocalKey(server.url));
  const listed = await tab.next("workspaces.listed");
  tab.close();
  const filesRoot = listed.workspaces[0]?.filesRoot ?? "";
  return {
    url: `${server.url}${filesRoot.slice(0, -1)}`,
    bare: `${server.url}/files/${host.id}`,
    folder,
  };
}

test("files are served under the workspace's capability, with a type and a sandbox", async () => {
  const { url, bare } = await serving();
  const headers = {};
  assert.equal((await fetch(`${bare}/Garden/beds.svg`)).status, 404);
  const svg = await fetch(`${url}/Garden/beds.svg`, { headers });
  assert.equal(svg.status, 200);
  assert.equal(svg.headers.get("content-type"), "image/svg+xml");
  assert.equal(
    svg.headers.get("content-security-policy"),
    "sandbox; frame-ancestors 'self'",
  );
  assert.equal(svg.headers.get("x-content-type-options"), "nosniff");
  const page = await fetch(`${url}/Garden.md`, { headers });
  assert.equal(await page.text(), "# Garden\n");
  const html = await fetch(`${url}/Garden/chart.html`, { headers });
  assert.equal(html.headers.get("content-security-policy"), miniAppPolicy);
  const script = await fetch(`${url}/Garden/notes.py`, { headers });
  assert.equal(script.headers.get("content-type"), "text/plain; charset=utf-8");
});

test("an artifact shown in a page also reports its height, in the same sandbox", async () => {
  const { url } = await serving();
  const headers = {};
  const plain = await fetch(`${url}/Garden/chart.html`, { headers });
  assert.equal(await plain.text(), "<script>document.title = 'ran'</script>");
  const shown = await fetch(`${url}/Garden/chart.html?embed`, {
    headers,
  });
  const body = await shown.text();
  const styles =
    '<base target="_blank"><link rel="stylesheet" href="/mini-app.css">';
  assert.ok(
    body.startsWith(styles) &&
      body.includes("window.conotes") &&
      body.indexOf("window.conotes") < body.indexOf("document.title"),
  );
  const page = await fetch(`${url}/Garden/page.html?embed`, { headers });
  const markup = await page.text();
  assert.ok(markup.includes("\n<p>Café</p>"));
  assert.ok(
    markup.startsWith(`<!-- mine -->\n<!DOCTYPE html>${styles}<script>`),
  );
  assert.match(body, /conotesHeight/);
  assert.equal(
    Number(shown.headers.get("content-length")),
    Buffer.byteLength(body),
  );
  assert.equal(shown.headers.get("content-security-policy"), miniAppPolicy);
  const svg = await fetch(`${url}/Garden/beds.svg?embed`, { headers });
  assert.doesNotMatch(await svg.text(), /conotesHeight/);
});

test("files outside the workspace and hidden files are never served", async () => {
  const { url } = await serving();
  const headers = {};
  for (const path of [
    "/.env",
    "/.conotes/key",
    "/.conotes/workspace.json",
    "/%2Econotes/key",
    "/Garden/..%2F..%2F.env",
    "/Garden/%2E%2E/.env",
    "/link.txt",
    "/state/key",
    "/state/workspace.json",
    "/env.txt",
    "/Garden",
    "/missing.png",
    "/%E0%A4%A",
  ]) {
    const response = await fetch(`${url}${path}`, { headers });
    assert.equal(response.status, 404, path);
  }
});

test("content types follow the extension", () => {
  assert.equal(workspaceContentType("a/photo.PNG"), "image/png");
  assert.equal(workspaceContentType("report.html"), "text/html; charset=utf-8");
  assert.equal(workspaceContentType("Makefile"), "text/plain; charset=utf-8");
  assert.equal(workspaceContentType("data.bin"), "application/octet-stream");
});
