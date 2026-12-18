import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chmod, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import type { Connection } from "@conotes/protocol";
import { temporaryFolder } from "../testing/runtimeHarness";
import {
  forgetConnection,
  loadConnection,
  loadConnections,
  newKeyPair,
  recordMirrorFolder,
  saveConnection,
} from "./connections";

function connection(server: string): Connection {
  return {
    server,
    runtimeId: randomUUID(),
    token: "t".repeat(43),
    workspaceId: randomUUID(),
    workspaceName: "Notes",
    owner: "Ada",
    ...newKeyPair(),
  };
}

async function paired(): Promise<{ home: string; path: string }> {
  const home = await temporaryFolder("conotes-connections-home-");
  await saveConnection(home, connection("https://one.example"));
  return { home, path: join(home, ".conotes", "connections.json") };
}

test("an unreadable connections file is never overwritten by the next pairing", async () => {
  const { home, path } = await paired();
  const before = await readFile(path, "utf8");
  await chmod(path, 0o000);
  try {
    await assert.rejects(
      saveConnection(home, connection("https://two.example")),
      /connections\.json/,
    );
  } finally {
    await chmod(path, 0o600);
  }
  assert.equal(await readFile(path, "utf8"), before);
});

test("a corrupt connections file names the file, and a loose one is tightened", async () => {
  const { home, path } = await paired();
  await chmod(path, 0o644);
  assert.notEqual(await loadConnection(home, "https://one.example"), null);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  await writeFile(path, "{not json");
  await assert.rejects(
    loadConnection(home, "https://one.example"),
    /connections\.json/,
  );
});

test("leaving one server while another's connection is saved keeps it left", async () => {
  const home = await temporaryFolder("conotes-connections-home-");
  const a = connection("https://a.example");
  const b = connection("https://b.example");
  await saveConnection(home, a);
  await saveConnection(home, b);
  await Promise.all([
    saveConnection(home, b),
    forgetConnection(home, a.server),
  ]);
  assert.deepEqual(Object.keys(await loadConnections(home)), [
    "https://b.example",
  ]);
});

test("two joins approved together keep both connections", async () => {
  const home = await temporaryFolder("conotes-connections-home-");
  await Promise.all([
    saveConnection(home, connection("https://a.example")),
    saveConnection(home, connection("https://b.example")),
  ]);
  assert.deepEqual(Object.keys(await loadConnections(home)).toSorted(), [
    "https://a.example",
    "https://b.example",
  ]);
});

test("two workspaces on one server are kept, found and left one at a time", async () => {
  const home = await temporaryFolder("conotes-connections-home-");
  const first = connection("https://a.example");
  const second = connection("https://a.example");
  const address = `https://a.example/w/${second.workspaceId}`;
  await saveConnection(home, first);
  await saveConnection(home, second, address);
  await recordMirrorFolder(home, address, "/notes/second");
  assert.deepEqual(await loadConnection(home, "https://a.example/"), first);
  assert.equal((await loadConnection(home, address))?.folder, "/notes/second");
  await forgetConnection(home, address);
  assert.deepEqual(await loadConnections(home), { "https://a.example": first });
});
