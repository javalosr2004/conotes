import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "./workspaceHost";

test("the lock file refuses a second process on the same folder", async () => {
  const folder = await makeWorkspace({ "Notes.md": "Hi\n" });
  const first = await WorkspaceHost.open(folder);
  await assert.rejects(WorkspaceHost.open(folder), /Another CoNotes process/);
  await first.close();
  const second = await WorkspaceHost.open(folder);
  await second.close();
});

test("a lock left by a process that is gone is taken over", async () => {
  const folder = await makeWorkspace({ ".conotes/lock": "999999999\n" });
  const host = await WorkspaceHost.open(folder);
  await host.close();
  await writeFile(join(folder, ".conotes", "lock"), "999999999\n");
  await (await WorkspaceHost.open(folder)).close();
});

test("a lock naming a live process that started later is taken over", async () => {
  const folder = await makeWorkspace({
    ".conotes/lock": "1 Thu Jan  1 00:00:00 1970\n",
  });
  const host = await WorkspaceHost.open(folder);
  const lock = await readFile(join(folder, ".conotes", "lock"), "utf8");
  assert.match(lock, new RegExp(`^${process.pid} \\S`));
  await host.close();
});
