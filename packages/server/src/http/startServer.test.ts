import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { startServer } from "./startServer";
import type { RunningServer } from "./startServer";

async function webApp(): Promise<{ folder: string; server: RunningServer }> {
  const folder = await mkdtemp(join(tmpdir(), "conotes-web-"));
  await mkdir(join(folder, "assets"));
  await writeFile(join(folder, "index.html"), "<!doctype html>");
  await writeFile(join(folder, "assets", "app.js"), "export {};");
  const server = await startServer({
    webAppFolder: folder,
    host: "127.0.0.1",
    port: 0,
    workspaces: [],
    key: "test-key",
  });
  return { folder, server };
}

test(
  "a file that cannot be opened is not found and the server keeps going",
  { timeout: 5000 },
  async () => {
    const { folder, server } = await webApp();
    try {
      await writeFile(join(folder, "assets", "locked.js"), "secret");
      await chmod(join(folder, "assets", "locked.js"), 0o000);
      const locked = await fetch(`${server.url}/assets/locked.js`);
      assert.equal(locked.status, 404);
      const app = await fetch(`${server.url}/assets/app.js`);
      assert.equal(await app.text(), "export {};");
    } finally {
      await server.close();
      await rm(folder, { recursive: true, force: true });
    }
  },
);

test(
  "only real files under assets are cached for good",
  { timeout: 5000 },
  async () => {
    const { folder, server } = await webApp();
    try {
      const asset = await fetch(`${server.url}/assets/app.js`);
      assert.equal(
        asset.headers.get("cache-control"),
        "public, max-age=31536000, immutable",
      );
      const typo = await fetch(`${server.url}/assets/typo`);
      assert.equal(await typo.text(), "<!doctype html>");
      assert.equal(typo.headers.get("cache-control"), "no-cache");
    } finally {
      await server.close();
      await rm(folder, { recursive: true, force: true });
    }
  },
);

test(
  "the app runs only its own scripts and reaches only its own server",
  { timeout: 5000 },
  async () => {
    const { folder, server } = await webApp();
    try {
      const page = await fetch(`${server.url}/`);
      const policy = page.headers.get("content-security-policy") ?? "";
      const host = new URL(server.url).host;
      assert.match(policy, /script-src 'self'(;|$)/);
      assert.match(policy, /img-src 'self' data: blob:(;|$)/);
      assert.ok(
        policy.includes(`connect-src 'self' ws://${host} wss://${host}`),
        policy,
      );
    } finally {
      await server.close();
      await rm(folder, { recursive: true, force: true });
    }
  },
);
