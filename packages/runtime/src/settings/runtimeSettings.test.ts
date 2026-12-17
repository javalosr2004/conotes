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
