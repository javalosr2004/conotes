import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { WebSocket } from "ws";
import { Tab } from "./testing/agentTabs";

const entry = fileURLToPath(new URL("./index.ts", import.meta.url));

function startChild(dataFolder: string, web: string) {
  const script = [
    `import { serveTeam, stopOnSignals } from ${JSON.stringify(entry)};`,
    "const server = await serveTeam({",
    `  dataFolder: ${JSON.stringify(dataFolder)},`,
    `  webAppFolder: ${JSON.stringify(web)},`,
    '  host: "127.0.0.1",',
    "  port: 0,",
    '  setupCode: "signal-test-code",',
    "  hostOptions: { saveDelayMs: 600000, snapshotDelayMs: 600000 },",
    "});",
    "stopOnSignals(server.close);",
    "console.log(server.url);",
  ].join("\n");
  return spawn(
    process.execPath,
    ["--import", "tsx", "--input-type=module", "-e", script],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

test("SIGTERM stops a team server after saving every confirmed edit", async () => {
  const root = await mkdtemp(join(tmpdir(), "conotes-signal-"));
  after(() => rm(root, { recursive: true, force: true }));
  const web = join(root, "web");
  await mkdir(web);
  await writeFile(join(web, "index.html"), "<!doctype html>");
  const dataFolder = join(root, "data");
  const child = startChild(dataFolder, web);
  after(() => child.kill("SIGKILL"));
  const exited = new Promise<number | null>((resolve) => {
    child.once("exit", resolve);
  });
  const url = await new Promise<string>((resolve, reject) => {
    child.stdout.once("data", (data: Buffer) => {
      resolve(data.toString().trim());
    });
    child.once("exit", () => {
      reject(new Error("The server did not start"));
    });
  });
  const post = (path: string, body: unknown, cookie = "") =>
    fetch(`${url}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify(body),
    });
  const setup = await post("/api/setup", {
    name: "Ana",
    email: "ana@example.com",
    password: "correct horse battery",
    code: "signal-test-code",
  });
  const cookie = setup.headers.get("set-cookie")?.split(";")[0] ?? "";
  const created: unknown = await (
    await post("/api/workspaces", { name: "Team" }, cookie)
  ).json();
  const workspaceId =
    typeof created === "object" && created !== null && "workspaceId" in created
      ? String(created.workspaceId)
      : "";
  const folder = join(dataFolder, "workspaces", workspaceId);
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "Plan.md"), "# Plan\n");
  const sockets = new Set<WebSocket>();
  const tab = Tab.connect(url, cookie, sockets);
  await tab.wait("workspaces.listed");
  await tab.join(workspaceId);
  const pageId = await tab.subscribe("Plan.md");
  const version =
    tab.of("page.snapshot").find((m) => m.pageId === pageId)?.version ?? 0;
  tab.send({
    type: "page.steps",
    pageId,
    version,
    clientId: tab.clientId,
    steps: [
      {
        stepType: "replace",
        from: 1,
        to: 1,
        slice: { content: [{ type: "text", text: "Saved " }] },
      },
    ],
  });
  await tab.wait("page.steps", (message) => message.clientId === tab.clientId);
  assert.equal(await readFile(join(folder, "Plan.md"), "utf8"), "# Plan\n");

  child.kill("SIGTERM");
  assert.equal(await exited, 0);
  assert.match(await readFile(join(folder, "Plan.md"), "utf8"), /# Saved Plan/);
  assert.equal(await exists(join(dataFolder, "lock")), false);
  assert.equal(await exists(join(folder, ".conotes", "lock")), false);
  assert.equal(await exists(join(dataFolder, "backup.sock")), false);
  for (const socket of sockets) socket.terminate();
});
