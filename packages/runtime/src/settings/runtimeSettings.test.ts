import assert from "node:assert/strict";
import { chmod, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { temporaryFolder } from "../testing/runtimeHarness";
import { changedSettings, loadSettings, saveSettings } from "./runtimeSettings";

async function settingsFile(): Promise<{ home: string; path: string }> {
  const home = await temporaryFolder("conotes-settings-home-");
  const settings = changedSettings(await loadSettings(home), {
    kind: "agent.enable",
    agent: "codex",
    enabled: false,
  });
  await saveSettings(home, settings);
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
