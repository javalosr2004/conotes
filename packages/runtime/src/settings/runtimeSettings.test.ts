import assert from "node:assert/strict";
import { chmod, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { temporaryFolder } from "../testing/runtimeHarness";
import {
  ComputerSettings,
  changedSettings,
  loadSettings,
} from "./runtimeSettings";

async function settingsFile(): Promise<{ home: string; path: string }> {
  const home = await temporaryFolder("conotes-settings-home-");
  await (
    await ComputerSettings.of(home)
  ).change((settings) =>
    changedSettings(settings, {
      kind: "agent.enable",
      agent: "codex",
      enabled: false,
    }),
  );
  return { home, path: join(home, ".conotes", "runtime.json") };
}

test("unreadable runtime settings stop the runtime instead of being replaced", async () => {
  const { home, path } = await settingsFile();
  const before = await readFile(path, "utf8");
  await chmod(path, 0o000);
  try {
    await assert.rejects(loadSettings(home), /runtime\.json/);
  } finally {
    await chmod(path, 0o644);
  }
  assert.equal(await readFile(path, "utf8"), before);
  assert.deepEqual((await loadSettings(home)).disabled, ["codex"]);
});

test("corrupt runtime settings name the file in their error", async () => {
  const { home, path } = await settingsFile();
  await writeFile(path, "{not json");
  await assert.rejects(loadSettings(home), /runtime\.json/);
});

test("how many agents may hand work along is kept per computer and per joined server", async () => {
  const { home, path } = await settingsFile();
  const computer = await ComputerSettings.of(home);
  assert.equal(computer.allowedFor(undefined).agentHandoffs, 10);
  await computer.change((settings) =>
    changedSettings(settings, { kind: "handoffs", agentHandoffs: 0 }),
  );
  await computer.changeServer("https://team.example", { agentHandoffs: 25 });
  assert.equal(computer.allowedFor(undefined).agentHandoffs, 0);
  assert.equal(computer.allowedFor("https://team.example").agentHandoffs, 25);
  assert.equal(computer.allowedFor("https://other.example").agentHandoffs, 10);
  const saved = await loadSettings(home);
  assert.equal(saved.agentHandoffs, 0);
  assert.equal(saved.servers["https://team.example"]?.agentHandoffs, 25);
  await writeFile(
    path,
    JSON.stringify(saved, (key, value: unknown) =>
      key === "agentHandoffs" ? undefined : value,
    ),
  );
  const older = await loadSettings(home);
  assert.equal(older.agentHandoffs, 10);
  assert.equal(older.servers["https://team.example"]?.agentHandoffs, 10);
});
