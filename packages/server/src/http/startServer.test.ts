import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { startServer } from "./startServer";
import type { RunningServer } from "./startServer";
import { homeOf } from "../testing/homeOf";

async function webApp(): Promise<{ folder: string; server: RunningServer }> {
  const folder = await mkdtemp(join(tmpdir(), "conotes-web-"));
  await mkdir(join(folder, "assets"));
  await writeFile(join(folder, "index.html"), "<!doctype html>");
  await writeFile(join(folder, "assets", "app.js"), "export {};");
  const server = await startServer({
    webAppFolder: folder,
    host: "127.0.0.1",
    port: 0,
    home: homeOf([]),
    key: "test-key",
    command: "conotes",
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

test(
  "remote images load only in a walled-off frame, never in the app",
  { timeout: 5000 },
  async () => {
    const { folder, server } = await webApp();
    try {
      const app = await fetch(`${server.url}/Roadmap`);
      assert.match(
        app.headers.get("content-security-policy") ?? "",
        /img-src 'self' data: blob:;/,
      );
      const frame = await fetch(`${server.url}/remote-image`);
      const policy = frame.headers.get("content-security-policy") ?? "";
      const body = await frame.text();
      assert.match(policy, /^sandbox allow-scripts; default-src 'none'/);
      assert.match(policy, /img-src https: http:;/);
      assert.equal(frame.headers.get("referrer-policy"), "no-referrer");
      const script = /<script>([\s\S]*)<\/script>/.exec(body)?.[1] ?? "";
      const hash = createHash("sha256").update(script).digest("base64");
      assert.ok(policy.includes(`script-src 'sha256-${hash}'`));
      assert.doesNotMatch(policy, /connect-src|unsafe/);
    } finally {
      await server.close();
      await rm(folder, { recursive: true, force: true });
    }
  },
);
