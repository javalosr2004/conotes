import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, mock, test } from "node:test";
import type { RuntimeToServerMessage } from "@conotes/protocol";
import { Runtime } from "../runtime";
import { sourceToolBridge } from "../tools/sourceToolBridge";
import { temporaryFolder } from "../testing/runtimeHarness";
import { installCatalogAgent } from "./agentStates";

async function npmInTemporaryFolders(): Promise<void> {
  const npm = await temporaryFolder("conotes-npm-");
  process.env.npm_config_cache = join(npm, "cache");
  process.env.npm_config_logs_dir = join(npm, "logs");
}

test("agents that are missing show how to get them, and an adapter installs into the home folder", async () => {
  await npmInTemporaryFolders();
  const home = await temporaryFolder("conotes-install-home-");
  const folder = await temporaryFolder("conotes-install-folder-");
  const adapter = join(await temporaryFolder("conotes-adapter-"), "adapter");
  await mkdir(adapter);
  await writeFile(
    join(adapter, "package.json"),
    JSON.stringify({
      name: "conotes-test-adapter",
      version: "1.0.0",
      bin: { "conotes-test-adapter": "bin.js" },
    }),
  );
  await writeFile(join(adapter, "bin.js"), "#!/usr/bin/env node\n");
  const sent: RuntimeToServerMessage[] = [];
  let installed = (): void => undefined;
  const ready = new Promise<void>((resolve) => {
    installed = resolve;
  });
  const runtime = await Runtime.start({
    folder,
    home,
    toolBridge: sourceToolBridge(),
    send: (message) => {
      sent.push(message);
      if (
        message.type === "runtime.status" &&
        message.status.agents[1]?.state === "ready"
      ) {
        installed();
      }
    },
    catalog: [
      {
        id: "absent",
        name: "Absent",
        finds: "conotes-no-such-program",
        launch: (found) => ({ command: found, args: [], env: {} }),
      },
      {
        id: "adapted",
        name: "Adapted",
        finds: process.execPath,
        adapter: { package: adapter, bin: "conotes-test-adapter" },
        launch: (found, path) => ({
          command: path ?? found,
          args: [],
          env: {},
        }),
      },
      {
        id: "orphan",
        name: "Orphan",
        finds: "conotes-no-such-program",
        adapter: { package: adapter, bin: "conotes-test-adapter" },
        launch: (found) => ({ command: found, args: [], env: {} }),
      },
    ],
  });
  after(() => runtime.close());
  const states = () =>
    runtime.status().agents.map(({ id, state, message, installable }) => ({
      id,
      state,
      message,
      installable,
    }));
  assert.deepEqual(states(), [
    {
      id: "absent",
      state: "not-installed",
      message: "Install conotes-no-such-program on this computer",
      installable: false,
    },
    {
      id: "adapted",
      state: "not-installed",
      message: "Install the Adapted adapter",
      installable: true,
    },
    {
      id: "orphan",
      state: "not-installed",
      message: "Install conotes-no-such-program on this computer",
      installable: false,
    },
  ]);
  runtime.receive({
    v: 1,
    type: "runtime.configure",
    change: { kind: "agent.install", agent: "adapted" },
  });
  await ready;
  assert.equal(states()[1]?.state, "ready");
  const reported = sent.flatMap((message) =>
    message.type === "runtime.status" ? [message.status.agents[1]?.state] : [],
  );
  assert.deepEqual(reported, ["installing", "ready"]);
});

test("a failed install tells the terminal what npm said, without a stack trace", async () => {
  await npmInTemporaryFolders();
  const home = await temporaryFolder("conotes-install-home-");
  const missing = join(await temporaryFolder("conotes-adapter-"), "gone");
  const logged: string[] = [];
  mock.method(console, "error", (...parts: unknown[]) => {
    logged.push(parts.map(String).join(" "));
  });
  const states: string[] = [];
  try {
    await installCatalogAgent(
      home,
      {
        id: "broken",
        name: "Broken",
        finds: process.execPath,
        adapter: { package: missing, bin: "conotes-test-adapter" },
        launch: (found) => ({ command: found, args: [], env: {} }),
      },
      (problem) => {
        states.push(problem?.state ?? "cleared");
      },
    );
  } finally {
    mock.restoreAll();
  }
  assert.deepEqual(states, ["installing", "failed"]);
  const text = logged.join("\n");
  assert.match(text, /^Could not install Broken\. npm said:\nnpm error/);
  assert.doesNotMatch(text, /^\s+at /m);
  assert.doesNotMatch(text, /stderr:/);
});
