import assert from "node:assert/strict";
import { test } from "node:test";
import { TestClient, pageIdAt } from "../testing/testClient";
import { makeWorkspace, readText } from "../testing/workspaceFolder";
import { WorkspaceHost } from "./workspaceHost";
import { statePath } from "./workspaceFolder";

const quick = { saveDelayMs: 20, snapshotDelayMs: 600_000 };

test("a favorite is kept in favorites.json and gives the page its id", async () => {
  const folder = await makeWorkspace({
    "Welcome.md": "# Welcome\n",
    "Research/Sources.md": "- one\n",
  });
  const host = await WorkspaceHost.open(folder, quick);
  const ana = new TestClient(host, "ana");
  const other = new TestClient(host, "other-tab");
  assert.deepEqual(ana.last("favorites.changed")?.pageIds, []);
  const research = pageIdAt(host, "Research");
  await ana.request({
    v: 1,
    type: "favorite.set",
    pageId: research,
    favorite: true,
  });
  assert.deepEqual(other.last("favorites.changed")?.pageIds, [research]);
  assert.match(await readText(folder, "Research.md"), new RegExp(research));
  assert.deepEqual(
    JSON.parse(await readText(folder, statePath("", "favorites.json"))),
    [research],
  );
  await ana.request({
    v: 1,
    type: "page.rename",
    path: "Research.md",
    title: "Sources and notes",
  });
  assert.equal(pageIdAt(host, "Sources and notes.md"), research);
  await host.close();

  const reopened = await WorkspaceHost.open(folder, quick);
  const later = new TestClient(reopened, "later");
  assert.deepEqual(later.last("favorites.changed")?.pageIds, [research]);
  await later.request({
    v: 1,
    type: "favorite.set",
    pageId: research,
    favorite: false,
  });
  assert.deepEqual(later.last("favorites.changed")?.pageIds, []);
  await assert.rejects(
    later.request({
      v: 1,
      type: "favorite.set",
      pageId: "4a7a4c1e-2f6b-4d3a-9c1e-5b6d7e8f9a0b",
      favorite: true,
    }),
    /No such page/,
  );
  await reopened.close();
});
