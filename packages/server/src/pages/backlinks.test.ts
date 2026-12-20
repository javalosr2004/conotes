import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { ownerAccess } from "@conotes/core";
import { reportFile } from "../testing/fakeRuntime";
import { TestClient, pageIdAt } from "../testing/testClient";
import { eventually, makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";

const quick = {
  saveDelayMs: 20,
  snapshotDelayMs: 600_000,
  missingGraceMs: 50,
};

function linkedTitles(host: WorkspaceHost, pageId: string): string[] {
  return host.links
    .linkedFrom("local", pageId)
    .map(({ title, snippet }) => `${title}: ${snippet}`);
}

async function writeByHand(
  host: WorkspaceHost,
  folder: string,
  path: string,
  content: string,
): Promise<void> {
  await writeFile(join(folder, path), content);
  await reportFile(host, {
    v: 1,
    type: "file.changed",
    path,
    baseVersion: null,
    content,
  });
}

test("Linked from follows edits, renames, moves, trash and restore", async () => {
  const folder = await makeWorkspace({
    "Plan.md": "Dates live in [Bee](Bee.md) for now.\n",
    "Bee.md": "Bee\n",
    "Chip.md": "[Bee](Bee.md)\n",
    "Archive.md": "Old\n",
    "Self.md": "See [me](Self.md) and [web](https://example.com/Bee.md)\n",
  });
  const host = await WorkspaceHost.open(folder, quick);
  const plan = pageIdAt(host, "Plan.md");
  const bee = pageIdAt(host, "Bee.md");
  const chip = pageIdAt(host, "Chip.md");
  const ana = new TestClient(host, "ana");
  await ana.open(bee);
  assert.deepEqual(ana.last("page.links")?.links, [
    { pageId: chip, snippet: "" },
    { pageId: plan, snippet: "Dates live in Bee for now." },
  ]);
  assert.deepEqual(linkedTitles(host, pageIdAt(host, "Self.md")), []);

  const ben = new TestClient(host, "ben");
  await ben.open(plan);
  ben.type(" Soon.");
  await ben.pushUntilConfirmed();
  await eventually(() =>
    ana
      .last("page.links")
      ?.links.some((link) => link.snippet.endsWith("for now. Soon.")),
  );

  await ana.request({
    v: 1,
    type: "page.rename",
    path: "Plan.md",
    title: "Roadmap",
  });
  await ana.request({
    v: 1,
    type: "page.rename",
    path: "Bee.md",
    title: "Hive",
  });
  assert.equal(pageIdAt(host, "Hive.md"), bee);
  await ana.request({
    v: 1,
    type: "page.move",
    path: "Roadmap.md",
    parent: "Archive.md",
    index: 0,
  });
  await eventually(() =>
    host.links
      .linkedFrom("local", bee)
      .some((link) => link.path === "Archive/Roadmap.md"),
  );
  assert.deepEqual(linkedTitles(host, bee), [
    "Chip: ",
    "Roadmap: Dates live in Bee for now. Soon.",
  ]);

  await ana.request({ v: 1, type: "page.trash", path: "Chip.md" });
  assert.deepEqual(
    ana.last("page.links")?.links.map((link) => link.pageId),
    [plan],
  );
  await ana.request({ v: 1, type: "trash.list" });
  const trashId = ana.last("trash.listed")?.items[0]?.id ?? "";
  await ana.request({ v: 1, type: "trash.restore", trashId });
  assert.deepEqual(
    ana.last("page.links")?.links.map((link) => link.pageId),
    [chip, plan],
  );

  await rm(join(folder, "Chip.md"));
  await reportFile(host, { v: 1, type: "file.removed", path: "Chip.md" });
  await eventually(() => ana.last("page.links")?.links.length === 1);
  await host.close();
});

test("a link written by hand on disk shows up, even before its page exists", async () => {
  const folder = await makeWorkspace({
    "Bee.md": "Bee\n",
    "Notes.md": "Nothing yet\n",
  });
  const host = await WorkspaceHost.open(folder, quick);
  const bee = pageIdAt(host, "Bee.md");
  const ana = new TestClient(host, "ana");
  await ana.open(bee);
  assert.deepEqual(ana.last("page.links")?.links, []);
  await writeByHand(
    host,
    folder,
    "Notes.md",
    "Nothing yet, but [the bee](Bee.md) and [later](Later.md)\n",
  );
  await eventually(() => ana.last("page.links")?.links.length === 1);
  assert.deepEqual(linkedTitles(host, bee), [
    "Notes: Nothing yet, but the bee and later",
  ]);
  await writeByHand(host, folder, "Fresh.md", "Also [bee](Bee.md)\n");
  await eventually(() => ana.last("page.links")?.links.length === 2);

  const later = randomUUID();
  await ana.request({
    v: 1,
    type: "page.create",
    pageId: later,
    parent: null,
    title: "Later",
  });
  assert.deepEqual(
    host.links.linkedFrom("local", later).map((link) => link.title),
    ["Notes"],
  );
  await host.close();
});

test("a person sees backlinks only from pages they can open", async () => {
  const folder = await makeWorkspace({
    "Shared.md": "Shared\n",
    "Shared/Inside.md": "Up to [shared](../Shared.md)\n",
    "Secret plans.md": "Hidden [shared](Shared.md) mention\n",
  });
  let shared = "";
  const host = await WorkspaceHost.open(folder, {
    ...quick,
    accessOf: (userId) =>
      userId === "guest"
        ? { role: null, pages: [{ pageId: shared, role: "viewer" }] }
        : ownerAccess,
  });
  shared = pageIdAt(host, "Shared.md");
  const inside = pageIdAt(host, "Shared/Inside.md");
  const secret = pageIdAt(host, "Secret plans.md");
  const guest = new TestClient(host, "guest-tab", "Guest", "guest");
  await guest.open(shared);
  assert.deepEqual(guest.last("page.links")?.links, [
    { pageId: inside, snippet: "Up to shared" },
  ]);
  assert.deepEqual(
    host.links.linkedFrom("local", shared).map((link) => link.pageId),
    [inside, secret],
  );
  assert.equal(JSON.stringify(guest.messages).includes("Secret plans"), false);
  const owner = new TestClient(host, "owner-tab");
  await owner.open(secret);
  owner.type(" more");
  await owner.pushUntilConfirmed();
  await eventually(() =>
    host.links
      .linkedFrom("local", shared)
      .some((link) => link.snippet.endsWith("mention more")),
  );
  assert.equal(JSON.stringify(guest.messages).includes("mention"), false);
  await host.close();
});

test("wikilink backlinks follow aliases, embeds, renamed pages and source moves", async () => {
  const folder = await makeWorkspace({
    "Plan.md": "The plan\n",
    "Notes.md": "Read [[Plan]], [[plan#Dates|our plan]] and ![[Plan]].\n",
    "Archive.md": "Archive\n",
    "Archive/Plan.md": "Other plan\n",
  });
  const host = await WorkspaceHost.open(folder, quick);
  try {
    const plan = pageIdAt(host, "Plan.md");
    const notes = pageIdAt(host, "Notes.md");
    assert.deepEqual(
      host.links.linkedFrom("local", plan).map(({ pageId }) => pageId),
      [notes],
    );
    const client = new TestClient(host, "wiki");
    await client.request({
      v: 1,
      type: "page.rename",
      path: "Plan.md",
      title: "Roadmap",
    });
    await eventually(async () =>
      (await readFile(join(folder, "Notes.md"), "utf8")).includes(
        "Read [[Roadmap]], [[Roadmap#Dates|our plan]] and ![[Roadmap]].",
      ),
    );
    assert.deepEqual(
      host.links.linkedFrom("local", plan).map(({ pageId }) => pageId),
      [notes],
    );
    await client.request({
      v: 1,
      type: "page.move",
      path: "Notes.md",
      parent: "Archive.md",
      index: 0,
    });
    assert.deepEqual(
      host.links.linkedFrom("local", plan).map(({ pageId }) => pageId),
      [notes],
    );
  } finally {
    await host.close();
    await rm(folder, { recursive: true, force: true });
  }
});
