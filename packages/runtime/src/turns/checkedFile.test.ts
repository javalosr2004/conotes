import assert from "node:assert/strict";
import {
  mkdir,
  readFile,
  realpath,
  rename,
  symlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { Worker } from "node:worker_threads";
import { temporaryFolder } from "../testing/runtimeHarness";
import { readCheckedFile, writeCheckedFile } from "./checkedFile";
import { rootOf } from "./pathRoots";
import { TurnRun } from "./turnRun";

const linksWork = process.platform !== "win32";

async function placeBesideSecret() {
  const home = await realpath(await temporaryFolder("conotes-checked-"));
  const place = join(home, "code", "app");
  const secrets = join(home, ".ssh");
  await mkdir(join(place, "keys"), { recursive: true });
  await mkdir(secrets);
  await writeFile(join(place, "keys", "id_ed25519"), "inside\n");
  await writeFile(join(secrets, "id_ed25519"), "PRIVATE KEY\n");
  const roots = {
    workspace: join(home, "CoNotes", "Notes"),
    places: [place],
    conotes: join(home, ".conotes"),
  };
  await mkdir(roots.workspace, { recursive: true });
  return { home, place, secrets, roots };
}

async function checked(
  roots: Parameters<typeof rootOf>[0],
  path: string,
): Promise<string> {
  const found = await rootOf(roots, path);
  assert.notEqual(found, null, path);
  return found?.real ?? "";
}

async function swapForLink(folder: string, target: string): Promise<void> {
  await rename(folder, `${folder}-aside`);
  await symlink(target, folder);
}

test("a checked path reads and writes as before", async () => {
  const { place, roots } = await placeBesideSecret();
  const existing = await checked(roots, join(place, "keys", "id_ed25519"));
  assert.equal(await readCheckedFile(existing), "inside\n");
  await writeCheckedFile(existing, "changed\n");
  assert.equal(await readCheckedFile(existing), "changed\n");
  const fresh = await checked(roots, join(place, "keys", "new.txt"));
  await writeCheckedFile(fresh, "new\n");
  assert.equal(await readFile(join(place, "keys", "new.txt"), "utf8"), "new\n");
});

test(
  "a folder swapped for a link after the check is never read or written through",
  {
    skip: !linksWork,
  },
  async () => {
    const { place, secrets, roots } = await placeBesideSecret();
    const key = await checked(roots, join(place, "keys", "id_ed25519"));
    const fresh = await checked(roots, join(place, "keys", "authorized_keys"));
    await swapForLink(join(place, "keys"), secrets);
    await assert.rejects(readCheckedFile(key), /changed while it was opened/);
    await assert.rejects(
      writeCheckedFile(key, "attacker\n"),
      /changed while it was opened/,
    );
    await assert.rejects(
      writeCheckedFile(fresh, "attacker\n"),
      /changed while it was opened/,
    );
    assert.equal(
      await readFile(join(secrets, "id_ed25519"), "utf8"),
      "PRIVATE KEY\n",
    );
    await assert.rejects(readFile(join(secrets, "authorized_keys")));
  },
);

test(
  "a file swapped for a link after the check is never read or written through",
  {
    skip: !linksWork,
  },
  async () => {
    const { place, secrets, roots } = await placeBesideSecret();
    const key = await checked(roots, join(place, "keys", "id_ed25519"));
    await rename(key, `${key}-aside`);
    await symlink(join(secrets, "id_ed25519"), key);
    await assert.rejects(readCheckedFile(key), /changed while it was opened/);
    await assert.rejects(
      writeCheckedFile(key, "attacker\n"),
      /changed while it was opened/,
    );
    assert.equal(
      await readFile(join(secrets, "id_ed25519"), "utf8"),
      "PRIVATE KEY\n",
    );
  },
);

const swapper = `
const { renameSync, symlinkSync } = require("node:fs");
const { workerData } = require("node:worker_threads");
const { folder, target, ms } = workerData;
symlinkSync(target, folder + "-link");
const end = Date.now() + ms;
while (Date.now() < end) {
  renameSync(folder, folder + "-aside");
  renameSync(folder + "-link", folder);
  renameSync(folder, folder + "-link");
  renameSync(folder + "-aside", folder);
}
`;

function swapWhile(folder: string, target: string, ms: number): Promise<void> {
  const worker = new Worker(swapper, {
    eval: true,
    workerData: { folder, target, ms },
  });
  return new Promise((resolve, reject) => {
    worker.once("error", reject);
    worker.once("exit", () => {
      resolve();
    });
  });
}

test(
  "ACP reads and writes racing a folder swap never land outside the place",
  {
    skip: !linksWork,
  },
  async () => {
    const { place, secrets, roots } = await placeBesideSecret();
    const run = new TurnRun("c1", "t1", {
      folder: roots.workspace,
      mirror: undefined,
      confined: false,
      places: [place],
      conotes: roots.conotes,
      send: () => undefined,
      permissionDefault: () => "allow-workspace-changes",
      runtimeWrote: () => ({ version: null }),
      writing: (work) => work(),
      notes: [],
    });
    const path = join(place, "keys", "id_ed25519");
    const swapping = swapWhile(join(place, "keys"), secrets, 1500);
    const end = Date.now() + 1500;
    const leaks: string[] = [];
    while (Date.now() < end) {
      const read = await run
        .handler()
        .readFile(path)
        .catch(() => null);
      if (read?.includes("PRIVATE KEY") === true) leaks.push("read");
      await run
        .handler()
        .writeFile(path, "attacker\n")
        .catch(() => undefined);
    }
    await swapping;
    assert.deepEqual(leaks, []);
    assert.equal(
      await readFile(join(secrets, "id_ed25519"), "utf8"),
      "PRIVATE KEY\n",
    );
  },
);
