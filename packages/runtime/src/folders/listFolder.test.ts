import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, realpath, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { FolderAnswer, FolderListing } from "@conotes/protocol";
import { RuntimeHarness, temporaryFolder } from "../testing/runtimeHarness";
import { listFolder } from "./listFolder";

async function computer(): Promise<{ home: string; outside: string }> {
  const home = await realpath(await temporaryFolder("conotes-folders-home-"));
  const outside = await realpath(await temporaryFolder("conotes-folders-out-"));
  await mkdir(join(home, "Projects", "garden"), { recursive: true });
  await mkdir(join(home, "projects 10"));
  await mkdir(join(home, "projects 9"));
  await mkdir(join(home, ".secret"));
  await writeFile(join(home, "todo.md"), "# Todo\n");
  await writeFile(join(home, ".env"), "A=1\n");
  await mkdir(join(outside, "Shared notes"));
  await symlink(outside, join(home, "Elsewhere"));
  await symlink(join(outside, "missing"), join(home, "Broken"));
  return { home, outside };
}

function listed(answer: FolderAnswer): FolderListing {
  if (answer.kind !== "listed") throw new Error(answer.message);
  return answer.listing;
}

test("a listing starts in the home folder and shows only visible folders, links marked", async () => {
  const { home } = await computer();
  const listing = listed(
    await listFolder({ path: null, hidden: false, files: false }, home),
  );
  assert.equal(listing.path, home);
  assert.equal(listing.home, home);
  assert.deepEqual(
    listing.entries.map((entry) => [entry.name, entry.kind, entry.link]),
    [
      ["Elsewhere", "folder", true],
      ["Projects", "folder", false],
      ["projects 9", "folder", false],
      ["projects 10", "folder", false],
    ],
  );
  assert.equal(listing.truncated, false);
});

test("hidden folders and files appear only when asked for", async () => {
  const { home } = await computer();
  const listing = listed(
    await listFolder({ path: home, hidden: true, files: true }, home),
  );
  const names = listing.entries.map((entry) => entry.name);
  assert.ok(names.includes(".secret"));
  assert.ok(names.includes(".env"));
  assert.deepEqual(
    listing.entries.find((entry) => entry.name === "todo.md"),
    { name: "todo.md", kind: "file", link: false },
  );
  assert.ok(names.indexOf("Projects") < names.indexOf("todo.md"));
});

test("opening a link resolves it, so the listing names where it really is", async () => {
  const { home, outside } = await computer();
  const listing = listed(
    await listFolder(
      { path: join(home, "Elsewhere"), hidden: false, files: false },
      home,
    ),
  );
  assert.equal(listing.path, outside);
  assert.deepEqual(
    listing.entries.map((entry) => entry.name),
    ["Shared notes"],
  );
  assert.equal(listing.parent, join(outside, ".."));
});

test("the top of the disk has no parent", async () => {
  const { home } = await computer();
  const listing = listed(
    await listFolder({ path: "/", hidden: false, files: false }, home),
  );
  assert.equal(listing.path, "/");
  assert.equal(listing.parent, null);
});

test("a missing folder, a file and an unreadable folder each fail with a reason", async () => {
  const { home } = await computer();
  const failure = async (path: string): Promise<string> => {
    const answer = await listFolder(
      { path, hidden: false, files: false },
      home,
    );
    if (answer.kind === "listed") throw new Error(`Listed ${path}`);
    return answer.message;
  };
  assert.match(await failure(join(home, "nope")), /does not exist/);
  assert.match(await failure(join(home, "todo.md")), /not a folder/);
  const locked = join(home, "locked");
  await mkdir(locked);
  await chmod(locked, 0o000);
  try {
    assert.match(await failure(locked), /cannot read/);
  } finally {
    await chmod(locked, 0o700);
  }
});

test("the runtime answers a folder request from the server on this computer", async () => {
  const harness = await RuntimeHarness.start({});
  await mkdir(join(harness.home, "Notes"));
  const requestId = randomUUID();
  harness.send({
    v: 1,
    type: "folders.list",
    requestId,
    request: { path: null, hidden: false, files: false },
  });
  const answer = await harness.wait(
    "folders.listed",
    (message) => message.requestId === requestId,
  );
  const listing = listed(answer.answer);
  assert.equal(listing.path, await realpath(harness.home));
  assert.ok(listing.entries.some((entry) => entry.name === "Notes"));
});
