import assert from "node:assert/strict";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { join } from "node:path";
import { after, test } from "node:test";
import { sourceToolBridge } from "@conotes/runtime";
import { WebSocket } from "ws";
import { startLocalApp } from "./home/localApp";
import type { LocalApp } from "./home/localApp";
import { localKeyFrom } from "./testing/localKey";
import { scratchHome } from "./testing/hostileServer";

interface Door {
  app: LocalApp;
  home: string;
  key: string;
  post: (
    path: string,
    body: unknown,
    headers?: Record<string, string>,
  ) => Promise<{ status: number; text: string; cookie: unknown }>;
}

function sent(
  url: string,
  method: string,
  headers: Record<string, string>,
  body = "",
): Promise<{ status: number; text: string; cookie: unknown }> {
  return new Promise((done, fail) => {
    const asked = request(url, { method, headers }, (response) => {
      let text = "";
      response.on("data", (chunk: Buffer) => {
        text += chunk.toString();
      });
      response.on("end", () => {
        done({
          status: response.statusCode ?? 0,
          text,
          cookie: response.headers["set-cookie"],
        });
      });
    });
    asked.on("error", fail);
    asked.end(body);
  });
}

function upgrade(
  url: string,
  headers: Record<string, string>,
): Promise<string> {
  return new Promise((done) => {
    const socket = new WebSocket(url, { headers });
    socket.on("open", () => {
      socket.close();
      done("open");
    });
    socket.on("unexpected-response", (_request, response) => {
      done(`refused ${String(response.statusCode)}`);
    });
    socket.on("error", (error) => {
      done(`error ${error.message}`);
    });
  });
}

async function door(): Promise<Door> {
  const home = await scratchHome();
  const web = join(home, "web");
  await mkdir(web);
  await writeFile(join(web, "index.html"), "<!doctype html>");
  await mkdir(join(home, ".ssh"));
  await writeFile(join(home, ".ssh", "id_ed25519"), "PRIVATE");
  const opened: string[] = [];
  const app = await startLocalApp({
    port: 0,
    home,
    here: home,
    webAppFolder: web,
    command: "conotes",
    toolBridge: sourceToolBridge(),
    openBrowser: (url) => opened.push(url),
  });
  after(() => app.close());
  const key = await localKeyFrom(app.openLink());
  return {
    app,
    home,
    key,
    post: (path, body, headers = {}) =>
      sent(
        `${app.url}${path}`,
        "POST",
        {
          "X-CoNotes-Key": key,
          "Content-Type": "application/json",
          ...headers,
        },
        JSON.stringify(body),
      ),
  };
}

test("no answer ever sets a cookie, and a key in the address opens nothing", async () => {
  const { app, key, post } = await door();
  const link = app.openLink();
  assert.doesNotMatch(link, new RegExp(key));
  assert.doesNotMatch(link, /[?]/);
  for (const answer of [
    await sent(`${app.url}/?key=${key}`, "GET", {}),
    await sent(`${app.url}/w/x`, "GET", {}),
    await sent(`${app.url}/api/session`, "GET", {}),
    await post("/api/home/folders", {
      path: null,
      hidden: false,
      files: false,
    }),
  ]) {
    assert.equal(answer.cookie, undefined);
  }
  const claimed = await sent(
    `${app.url}/api/local/key`,
    "POST",
    { Origin: app.url, "Content-Type": "application/json" },
    JSON.stringify({ code: new URL(app.openLink()).hash.slice(6) }),
  );
  assert.equal(claimed.status, 200);
  assert.equal(claimed.cookie, undefined);
  const withCookie = await sent(`${app.url}/api/home`, "GET", {
    Cookie: `conotes_key=${key}`,
  });
  assert.equal(withCookie.status, 401);
});

test("the key works only from this app's own address and origin", async () => {
  const { app, post } = await door();
  const port = new URL(app.url).port;
  const list = { path: null, hidden: false, files: false };
  assert.equal((await post("/api/home/folders", list)).status, 200);
  for (const headers of [
    { Host: `evil.example:${port}`, Origin: `http://evil.example:${port}` },
    { Origin: "http://evil.example" },
    { Origin: "null" },
    { Origin: `http://127.0.0.1:${String(Number(port) + 1)}` },
  ]) {
    assert.equal(
      (await post("/api/home/folders", list, headers)).status,
      401,
      JSON.stringify(headers),
    );
  }
  const socket = `ws://127.0.0.1:${port}/socket`;
  assert.equal(
    await upgrade(socket, { Origin: "http://evil.example" }),
    "refused 401",
  );
  assert.equal(
    await upgrade(socket, {
      Host: "evil.example",
      Origin: "http://evil.example",
    }),
    "refused 401",
  );
  assert.equal(await upgrade(socket, { Origin: app.url }), "open");
});

test("hidden and system folders are never opened or made into workspaces", async () => {
  const { home, post } = await door();
  await symlink(join(home, ".ssh"), join(home, "keys"));
  await mkdir(join(home, ".config", "notes"), { recursive: true });
  for (const folder of [
    join(home, ".ssh"),
    join(home, "keys"),
    join(home, ".config", "notes"),
    "/etc",
    "/usr/bin",
  ]) {
    const opened = await post("/api/home/open", { folder });
    assert.equal(opened.status, 400, folder);
    assert.match(opened.text, /hidden or system folders/);
  }
  for (const location of ["/etc", join(home, ".ssh"), join(home, "keys")]) {
    const made = await post("/api/home/workspaces", {
      name: "Notes",
      location,
    });
    assert.equal(made.status, 400, location);
  }
});
