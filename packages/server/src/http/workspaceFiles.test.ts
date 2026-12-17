import assert from "node:assert/strict";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, test } from "node:test";
import { makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";
import { startServer } from "./startServer";
import { workspaceContentType } from "./workspaceFiles";

async function serving(): Promise<{
  url: string;
  folder: string;
  cookie: string;
}> {
  const folder = await makeWorkspace({
    "Garden.md": "# Garden\n",
    "Garden/beds.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>",
    "Garden/photo.png": "png",
    "Garden/notes.py": "print('hi')",
    "Garden/chart.html": "<script>document.title = 'ran'</script>",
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
    workspaces: [host],
    key: "test-key",
  });
  after(async () => {
    await server.close();
    await host.close();
  });
  const link = await fetch(server.link, { redirect: "manual" });
  const cookie = link.headers.get("set-cookie")?.split(";")[0] ?? "";
  return { url: server.url, folder, cookie };
}

test("files are served with the key, a type and a sandbox", async () => {
  const { url, cookie } = await serving();
  const headers = { Cookie: cookie };
  assert.equal((await fetch(`${url}/files/Garden/beds.svg`)).status, 401);
  const svg = await fetch(`${url}/files/Garden/beds.svg`, { headers });
  assert.equal(svg.status, 200);
  assert.equal(svg.headers.get("content-type"), "image/svg+xml");
  assert.equal(svg.headers.get("content-security-policy"), "sandbox");
  assert.equal(svg.headers.get("x-content-type-options"), "nosniff");
  const page = await fetch(`${url}/files/Garden.md`, { headers });
  assert.equal(await page.text(), "# Garden\n");
  const html = await fetch(`${url}/files/Garden/chart.html`, { headers });
  assert.equal(
    html.headers.get("content-security-policy"),
    "sandbox allow-scripts; connect-src 'none'",
  );
  const script = await fetch(`${url}/files/Garden/notes.py`, { headers });
  assert.equal(script.headers.get("content-type"), "text/plain; charset=utf-8");
});

test("an artifact shown in a page also reports its height, in the same sandbox", async () => {
  const { url, cookie } = await serving();
  const headers = { Cookie: cookie };
  const plain = await fetch(`${url}/files/Garden/chart.html`, { headers });
  assert.equal(await plain.text(), "<script>document.title = 'ran'</script>");
  const shown = await fetch(`${url}/files/Garden/chart.html?embed`, {
    headers,
  });
  const body = await shown.text();
  assert.ok(body.startsWith("<script>document.title = 'ran'</script>"));
  assert.match(body, /conotesHeight/);
  assert.equal(
    Number(shown.headers.get("content-length")),
    Buffer.byteLength(body),
  );
  assert.equal(
    shown.headers.get("content-security-policy"),
    "sandbox allow-scripts; connect-src 'none'",
  );
  const svg = await fetch(`${url}/files/Garden/beds.svg?embed`, { headers });
  assert.doesNotMatch(await svg.text(), /conotesHeight/);
});

test("files outside the workspace and hidden files are never served", async () => {
  const { url, cookie } = await serving();
  const headers = { Cookie: cookie };
  for (const path of [
    "/files/.env",
    "/files/.conotes/key",
    "/files/.conotes/workspace.json",
    "/files/%2Econotes/key",
    "/files/Garden/..%2F..%2F.env",
    "/files/Garden/%2E%2E/.env",
    "/files/link.txt",
    "/files/state/key",
    "/files/state/workspace.json",
    "/files/env.txt",
    "/files/Garden",
    "/files/missing.png",
    "/files/%E0%A4%A",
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
