import assert from "node:assert/strict";
import { readFile, rename, stat } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { pageIdAt, TestClient } from "../testing/testClient";
import { makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "./workspaceHost";

test("a closed workspace has saved every tab's page and takes nothing more from them", async () => {
  const folder = await makeWorkspace({ "Notes.md": "Hi\n" });
  const host = await WorkspaceHost.open(folder);
  const ana = new TestClient(host, "ana");
  await ana.joined;
  await ana.open(pageIdAt(host, "Notes.md"));
  ana.type(" there");
  await ana.pushUntilConfirmed();
  await host.close();
  const saved = await readFile(join(folder, "Notes.md"), "utf8");
  assert.match(saved, /\nHi there\n$/);

  await rename(join(folder, ".conotes"), join(folder, ".aside"));
  ana.type(", late");
  await assert.rejects(ana.push(), /closed/);
  await assert.rejects(host.join(ana), /closed/);
  await host.leave(ana);
  assert.equal(await readFile(join(folder, "Notes.md"), "utf8"), saved);
  await assert.rejects(stat(join(folder, ".conotes")));
});
