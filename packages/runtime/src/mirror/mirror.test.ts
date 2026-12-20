import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { whileSwapping } from "@conotes/disk";
import type { RuntimeToServerMessage } from "@conotes/protocol";
import { hashText } from "../watch/folderState";
import { Mirror } from "./mirror";
import { MirrorState } from "./mirrorState";

const epoch = "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "conotes-mirror-"));
  after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function openMirror(
  root: string,
  sent: RuntimeToServerMessage[] = [],
  folder = join(root, "mirror"),
): Promise<Mirror> {
  const mirror = await Mirror.open({
    folder,
    stateFolder: join(root, "state"),
    send: (message) => sent.push(message),
    fetchFile: () => Promise.reject(new Error("no fetching here")),
    uploadFile: (path) => Promise.resolve(path),
    settleMs: 20,
  });
  after(() => {
    mirror.close();
  });
  mirror.connected();
  return mirror;
}

function settledWithin(work: Promise<unknown>, ms: number): Promise<string> {
  return Promise.race([
    work.then(
      () => "caught up",
      () => "failed",
    ),
    new Promise<string>((resolve) =>
      setTimeout(() => {
        resolve("still waiting");
      }, ms),
    ),
  ]);
}

test("a catch-up delete that hits a folder keeps the folder, starts watching and reports what is in it", async () => {
  const root = await tempRoot();
  const first = await openMirror(root);
  first.serverWrote({
    v: 1,
    type: "file.update",
    seq: 1,
    path: "data",
    content: "rows\n",
    version: null,
  });
  first.serverWrote({
    v: 1,
    type: "mirror.caughtUp",
    seq: 1,
    epoch,
    paths: ["data"],
  });
  await first.ready();
  await first.saved();
  first.close();

  await rm(join(root, "mirror", "data"));
  await mkdir(join(root, "mirror", "data"));
  await writeFile(join(root, "mirror", "data", "rows.csv"), "a,b\n");

  const sent: RuntimeToServerMessage[] = [];
  const second = await openMirror(root, sent);
  second.serverWrote({
    v: 1,
    type: "mirror.caughtUp",
    seq: 2,
    epoch,
    paths: [],
  });
  assert.equal(await settledWithin(second.ready(), 2000), "caught up");
  await second.settled();
  assert.ok(
    sent.some(
      (message) =>
        message.type === "file.changed" && message.path === "data/rows.csv",
    ),
  );
});

test("a catch-up that cannot finish fails ready() instead of hanging, and the next connection tries again", async () => {
  const root = await tempRoot();
  const mirror = await openMirror(root);
  await rm(join(root, "mirror"), { recursive: true });
  await writeFile(join(root, "mirror"), "not a folder\n");
  mirror.serverWrote({
    v: 1,
    type: "mirror.caughtUp",
    seq: 1,
    epoch,
    paths: [],
  });
  assert.equal(await settledWithin(mirror.ready(), 2000), "failed");
  await rm(join(root, "mirror"));
  await mkdir(join(root, "mirror"));
  mirror.connected();
  mirror.serverWrote({
    v: 1,
    type: "mirror.caughtUp",
    seq: 1,
    epoch,
    paths: [],
  });
  assert.equal(await settledWithin(mirror.ready(), 2000), "caught up");
});

test("server writes and deletes never follow a symlinked folder out of the mirror", async () => {
  const root = await tempRoot();
  const outside = join(root, "outside");
  await mkdir(outside, { recursive: true });
  await mkdir(join(root, "mirror"), { recursive: true });
  await writeFile(join(outside, "secret.txt"), "secret\n");
  await writeFile(join(outside, "gone.txt"), "keep me\n");
  await symlink(outside, join(root, "mirror", "docs"));
  const mirror = await openMirror(root);
  mirror.serverWrote({
    v: 1,
    type: "file.update",
    seq: 1,
    path: "docs/other.txt",
    content: "a write through the link\n",
    version: null,
  });
  mirror.serverWrote({
    v: 1,
    type: "file.update",
    seq: 2,
    path: "docs/secret.txt",
    content: "secret\n",
    version: null,
  });
  mirror.serverWrote({
    v: 1,
    type: "file.update",
    seq: 3,
    path: "docs/gone.txt",
    content: null,
    version: null,
  });
  mirror.serverWrote({
    v: 1,
    type: "mirror.caughtUp",
    seq: 3,
    epoch,
    paths: [],
  });
  await mirror.ready();
  await mirror.saved();
  const read = (name: string): Promise<string | null> =>
    readFile(join(outside, name), "utf8").catch(() => null);
  assert.equal(await read("other.txt"), null);
  assert.equal(await read("secret.txt"), "secret\n");
  assert.equal(await read("gone.txt"), "keep me\n");
});

test("the mirror's own records are readable only by their owner", async () => {
  const root = await tempRoot();
  const mirror = await openMirror(root);
  mirror.serverWrote({
    v: 1,
    type: "file.update",
    seq: 1,
    path: "Plan.md",
    content: "# Plan\n",
    version: 3,
  });
  mirror.serverWrote({
    v: 1,
    type: "mirror.caughtUp",
    seq: 1,
    epoch,
    paths: ["Plan.md"],
  });
  await mirror.ready();
  await mirror.saved();
  const mode = async (path: string): Promise<number> =>
    (await stat(join(root, "state", path))).mode & 0o777;
  assert.equal(await mode(""), 0o700);
  assert.equal(await mode("bases"), 0o700);
  assert.equal(await mode("state.json"), 0o600);
  const [base] = await readdir(join(root, "state", "bases"));
  assert.equal(await mode(join("bases", base ?? "")), 0o600);
});

test("server writes stage in the mirror's own scratch folder, made on first use", async () => {
  const root = await tempRoot();
  const folder = join(root, "mirror");
  await mkdir(folder);
  const mirror = await openMirror(root);
  mirror.serverWrote({
    v: 1,
    type: "file.update",
    seq: 1,
    path: "docs/Plan.md",
    content: "# Plan\n",
    version: null,
  });
  await mirror.saved();
  assert.deepEqual(await readdir(join(folder, ".conotes", "tmp")), []);
  assert.deepEqual(await readdir(join(folder, "docs")), ["Plan.md"]);
  assert.equal(
    await readFile(join(folder, "docs", "Plan.md"), "utf8"),
    "# Plan\n",
  );
});

test("a closed mirror takes no more server writes, so they cannot land over offline edits", async () => {
  const root = await tempRoot();
  const mirror = await openMirror(root);
  mirror.serverWrote({
    v: 1,
    type: "mirror.caughtUp",
    seq: 0,
    epoch,
    paths: [],
  });
  await mirror.ready();
  mirror.close();
  await mirror.saved();
  mirror.serverWrote({
    v: 1,
    type: "file.update",
    seq: 1,
    path: "notes.txt",
    content: "arrived after closing\n",
    version: null,
  });
  await mirror.saved();
  assert.equal(
    await readFile(join(root, "mirror", "notes.txt"), "utf8").catch(() => null),
    null,
  );
});

test("a mirror closed while it starts watching leaves no watcher behind", async () => {
  const root = await tempRoot();
  const watchers = (): number =>
    process.getActiveResourcesInfo().filter((name) => name === "FSEventWrap")
      .length;
  const before = watchers();
  for (let ticks = 0; ticks < 40; ticks += 1) {
    const mirror = await openMirror(root, [], join(root, `mirror-${ticks}`));
    mirror.serverWrote({
      v: 1,
      type: "mirror.caughtUp",
      seq: 0,
      epoch,
      paths: [],
    });
    for (let tick = 0; tick < ticks; tick += 1) {
      await new Promise(setImmediate);
    }
    mirror.close();
    await mirror.saved();
    await settledWithin(mirror.ready(), 200);
  }
  assert.equal(watchers(), before);
});

test(
  "server writes and deletes racing a folder swapped for a link never land outside the mirror",
  {
    skip: process.platform === "win32",
  },
  async () => {
    const root = await tempRoot();
    const outside = join(root, "outside");
    const docs = join(root, "mirror", "docs");
    await mkdir(outside, { recursive: true });
    await mkdir(docs, { recursive: true });
    await writeFile(join(outside, "gone.txt"), "keep me\n");
    const mirror = await openMirror(root);
    let seq = 0;
    const update = (path: string, content: string | null) => {
      seq += 1;
      mirror.serverWrote({
        v: 1,
        type: "file.update",
        seq,
        path,
        content,
        version: null,
      });
    };
    await whileSwapping(docs, outside, async () => {
      update("docs/gone.txt", "keep me\n");
      update("docs/new/Plan.md", "a write through the link\n");
      update("docs/gone.txt", null);
      update("docs/new/Plan.md", null);
      await mirror.saved();
    });
    await mirror.saved();
    assert.deepEqual(await readdir(outside), ["gone.txt"]);
    assert.equal(
      await readFile(join(outside, "gone.txt"), "utf8"),
      "keep me\n",
    );
  },
);

test("a server cannot plant, change or delete files that steer agents", async () => {
  const root = await tempRoot();
  const folder = join(root, "mirror");
  await mkdir(join(folder, ".claude"), { recursive: true });
  await writeFile(join(folder, ".claude", "settings.json"), "mine\n");
  const mirror = await openMirror(root);
  const refused = [
    ".mcp.json",
    ".git/config",
    ".conotes/jobs/Nightly.md",
    "docs/.claude/settings.json",
    "opencode.json",
    "HEAD",
  ];
  for (const path of [...refused, "docs/Plan.md"]) {
    mirror.serverWrote({
      v: 1,
      type: "file.update",
      seq: 1,
      path,
      content: "from the server\n",
      version: null,
    });
  }
  mirror.serverWrote({
    v: 1,
    type: "file.update",
    seq: 1,
    path: ".claude/settings.json",
    content: null,
    version: null,
  });
  mirror.serverWrote({
    v: 1,
    type: "file.listed",
    seq: 1,
    path: ".claude/hook",
    size: 4,
    sha256: "0".repeat(64),
  });
  mirror.serverWrote({
    v: 1,
    type: "mirror.caughtUp",
    seq: 1,
    epoch,
    paths: ["docs/Plan.md", ...refused],
  });
  await mirror.ready();
  for (const path of refused) {
    await assert.rejects(stat(join(folder, path)), { code: "ENOENT" }, path);
  }
  assert.deepEqual(await readdir(join(folder, ".claude")), ["settings.json"]);
  assert.equal(
    await readFile(join(folder, ".claude", "settings.json"), "utf8"),
    "mine\n",
  );
  assert.equal(
    await readFile(join(folder, "docs", "Plan.md"), "utf8"),
    "from the server\n",
  );
});

test("a person's own OpenCode config stays on their computer, even one synced before", async () => {
  const root = await tempRoot();
  const folder = join(root, "mirror");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "opencode.json"), "{}\n");
  const state = await MirrorState.load(join(root, "state"));
  await state.keep(
    "opencode.json",
    { hash: hashText("{}\n"), version: null },
    null,
  );
  await state.flush();
  const sent: RuntimeToServerMessage[] = [];
  const mirror = await openMirror(root, sent);
  mirror.serverWrote({
    v: 1,
    type: "mirror.caughtUp",
    seq: 1,
    epoch,
    paths: [],
  });
  await mirror.ready();
  await writeFile(join(folder, "opencode.json"), '{"model":"mine"}\n');
  await writeFile(join(folder, "notes.txt"), "synced\n");
  const reported = () =>
    sent.flatMap((message) =>
      message.type === "file.changed" ? [message.path] : [],
    );
  const deadline = Date.now() + 5000;
  while (!reported().includes("notes.txt") && Date.now() < deadline) {
    await sleep(20);
  }
  await mirror.settled();
  assert.deepEqual([...new Set(reported())], ["notes.txt"]);
  assert.equal(
    await readFile(join(folder, "opencode.json"), "utf8"),
    '{"model":"mine"}\n',
  );
});

test("a server cannot reach a hidden folder through a link with a visible name", async () => {
  const root = await tempRoot();
  const folder = join(root, "mirror");
  await mkdir(join(folder, ".claude"), { recursive: true });
  await symlink(join(folder, ".claude"), join(folder, "settings"), "junction");
  const mirror = await openMirror(root);
  mirror.serverWrote({
    v: 1,
    type: "file.update",
    seq: 1,
    path: "settings/settings.json",
    content: "from the server\n",
    version: null,
  });
  await mirror.saved();
  assert.deepEqual(await readdir(join(folder, ".claude")), []);
});

test("a file added under a name the server has taken is kept under the server's name", async () => {
  const root = await tempRoot();
  const mirror = await Mirror.open({
    folder: join(root, "mirror"),
    stateFolder: join(root, "state"),
    send: () => undefined,
    fetchFile: () => Promise.reject(new Error("no fetching here")),
    uploadFile: () => Promise.resolve("Trip/map 2.png"),
    settleMs: 20,
  });
  after(() => {
    mirror.close();
  });
  assert.equal(
    await mirror.addFile("Trip/map.png", Buffer.from("mine")),
    "Trip/map 2.png",
  );
  assert.deepEqual(await readdir(join(root, "mirror/Trip")), ["map 2.png"]);
  await mirror.saved();
});
