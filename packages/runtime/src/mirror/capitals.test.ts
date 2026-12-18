import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { RuntimeToServerMessage } from "@conotes/protocol";
import { filesUnder } from "../watch/folderState";
import { Mirror } from "./mirror";

const epoch = "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";
const plans =
  "---\nid: 53ec87b1-a000-8414-9258-10a6ea224dbc\n---\nMy daily plans.\n";
const today =
  "---\nid: aa7d638f-6dfd-8154-953a-5d55e55ba774\n---\nBook the hotel.\n";
const lower = { "Daily plans.md": plans, "Daily plans/Today.md": today };
const upper = { "Daily Plans.md": plans, "Daily Plans/Today.md": today };

interface Synced {
  mirror: Mirror;
  folder: string;
  sent: RuntimeToServerMessage[];
}

function serverHas(mirror: Mirror, files: Record<string, string>): void {
  for (const [path, content] of Object.entries(files)) {
    mirror.serverWrote({
      v: 1,
      type: "file.update",
      seq: 1,
      path,
      content,
      version: 1,
    });
  }
}

function serverRemoved(mirror: Mirror, files: Record<string, string>): void {
  for (const path of Object.keys(files)) {
    mirror.serverWrote({
      v: 1,
      type: "file.update",
      seq: 1,
      path,
      content: null,
      version: null,
    });
  }
}

async function caughtUp(
  mirror: Mirror,
  files: Record<string, string>,
): Promise<void> {
  mirror.serverWrote({
    v: 1,
    type: "mirror.caughtUp",
    seq: 1,
    epoch,
    paths: Object.keys(files),
  });
  await mirror.ready();
}

async function synced(files: Record<string, string>): Promise<Synced> {
  const root = await mkdtemp(join(tmpdir(), "conotes-capitals-"));
  const folder = join(root, "mirror");
  const sent: RuntimeToServerMessage[] = [];
  const mirror = await Mirror.open({
    folder,
    stateFolder: join(root, "state"),
    send: (message) => sent.push(message),
    fetchFile: () => Promise.reject(new Error("no fetching here")),
    uploadFile: () => Promise.resolve(),
    settleMs: 20,
  });
  after(async () => {
    mirror.close();
    await mirror.saved();
    await rm(root, { recursive: true, force: true });
  });
  mirror.connected();
  serverHas(mirror, files);
  await caughtUp(mirror, files);
  sent.length = 0;
  return { mirror, folder, sent };
}

async function filesIn(folder: string): Promise<Record<string, string>> {
  const paths = await filesUnder(folder, "", (path) =>
    path.startsWith(".conotes"),
  );
  const files: Record<string, string> = {};
  for (const path of paths.toSorted()) {
    files[path] = await readFile(join(folder, path), "utf8");
  }
  return files;
}

function reported(sent: RuntimeToServerMessage[]): RuntimeToServerMessage[] {
  return sent.filter(({ type }) => type.startsWith("file."));
}

async function reconnects(
  mirror: Mirror,
  files: Record<string, string>,
): Promise<void> {
  mirror.connected();
  await caughtUp(mirror, files);
  await mirror.settled();
}

for (const [order, steps] of [
  ["removes the old spelling first", [serverRemoved, serverHas]],
  ["sends the new spelling first", [serverHas, serverRemoved]],
] as const) {
  test(`a page the server renames only in capitals keeps its files when the server ${order}`, async () => {
    const { mirror, folder, sent } = await synced(lower);
    for (const step of steps) {
      step(mirror, step === serverHas ? upper : lower);
    }
    await mirror.saved();
    await mirror.settled();
    assert.deepEqual(await filesIn(folder), upper);
    await reconnects(mirror, upper);
    assert.deepEqual(await filesIn(folder), upper);
    assert.deepEqual(reported(sent), []);
  });
}

test("a rename in capitals made while this computer was away is taken in on the next catch-up", async () => {
  const { mirror, folder, sent } = await synced(lower);
  mirror.connected();
  serverHas(mirror, upper);
  await caughtUp(mirror, upper);
  await mirror.settled();
  assert.deepEqual(await filesIn(folder), upper);
  assert.deepEqual(reported(sent), []);
});

test("a server page goes into its folder even when an empty one is spelled differently", async () => {
  const { mirror, folder, sent } = await synced({});
  await mkdir(join(folder, "Daily plans"));
  await mirror.settled();
  mirror.connected();
  serverHas(mirror, upper);
  await caughtUp(mirror, upper);
  await mirror.settled();
  assert.deepEqual(await filesIn(folder), upper);
  assert.deepEqual(reported(sent), []);
});

test("a server with both spellings never hears that either was removed", async () => {
  const other = {
    "Daily plans.md":
      "---\nid: 9f0d3c52-1a7e-4c55-8f7a-0d2f6b1c9e11\n---\nOther.\n",
  };
  const both = { ...upper, ...other };
  const { mirror, sent } = await synced(both);
  await reconnects(mirror, both);
  await reconnects(mirror, both);
  assert.deepEqual(reported(sent), []);
});

test("an edit not yet sent survives a rename in capitals on the server", async () => {
  const { mirror, folder } = await synced(lower);
  mirror.connected();
  const edited = `${today}Pack a bag.\n`;
  await writeFile(join(folder, "Daily plans/Today.md"), edited);
  serverHas(mirror, upper);
  await caughtUp(mirror, upper);
  await mirror.settled();
  assert.deepEqual(await filesIn(folder), {
    ...upper,
    "Daily Plans/Today.md": edited,
  });
});

test("a rename in capitals on this computer reaches the server as a move", async () => {
  const { mirror, folder, sent } = await synced(lower);
  await rename(join(folder, "Daily plans.md"), join(folder, "Daily Plans.md"));
  await rename(join(folder, "Daily plans"), join(folder, "Daily Plans"));
  await mirror.settled();
  assert.deepEqual(
    reported(sent)
      .map((message) =>
        message.type === "file.moved"
          ? `${message.from} -> ${message.to}`
          : message.type,
      )
      .toSorted(),
    [
      "Daily plans.md -> Daily Plans.md",
      "Daily plans/Today.md -> Daily Plans/Today.md",
    ],
  );
});
