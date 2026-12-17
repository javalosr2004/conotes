import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { readOrCreateSecret } from "../accounts/linkSecret";
import { openStore } from "../store/store";
import type { Store } from "../store/store";
import { backUpTeam } from "./backup";
import type { PausedCopy } from "./backup";

interface DataFolder {
  root: string;
  data: string;
  store: Store;
  workspaceIds: string[];
}

async function dataFolder(): Promise<DataFolder> {
  const root = await mkdtemp(join(tmpdir(), "conotes-backup-"));
  const data = join(root, "data");
  await mkdir(join(data, "workspaces"), { recursive: true });
  await readOrCreateSecret(join(data, "secret"));
  const store = await openStore(join(data, "conotes.db"));
  store.accounts.setSetupCode("code");
  const user = store.accounts.completeSetup("code", {
    name: "Ana",
    email: "ana@example.com",
    passwordHash: "hash",
  });
  assert.equal(typeof user, "object");
  const workspaceIds = store.workspaces.all().map((item) => item.id);
  for (const id of workspaceIds) {
    await mkdir(join(data, "workspaces", id));
    await writeFile(join(data, "workspaces", id, "Plan.md"), "# Plan\n");
  }
  after(async () => {
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  return { root, data, store, workspaceIds };
}

const plainCopy =
  (data: string): PausedCopy =>
  (id, copy) =>
    copy(join(data, "workspaces", id));

test("a backup refuses any target inside the data folder, even through a link or another case", async () => {
  const team = await dataFolder();
  const workspace = join(team.data, "workspaces", team.workspaceIds[0] ?? "");
  const link = join(team.root, "backups");
  await symlink(workspace, link);
  const targets = [
    team.data,
    join(team.data, "backups", "today"),
    join(link, "nightly"),
    join(team.data, "Workspaces", team.workspaceIds[0] ?? "", "copy"),
  ];
  for (const target of targets) {
    await assert.rejects(
      backUpTeam(team.data, target, team.store, plainCopy(team.data)),
      /outside the data folder/,
      target,
    );
  }
  assert.deepEqual(await readdir(workspace), ["Plan.md"]);
  assert.ok(!(await readdir(team.data)).includes("backups"));
});

test("a backup cut off part way leaves no folder behind that a server could start on", async () => {
  const team = await dataFolder();
  const target = join(team.root, "backups", "today");
  await assert.rejects(
    backUpTeam(team.data, target, team.store, () =>
      Promise.reject(new Error("disk full")),
    ),
    /disk full/,
  );
  assert.deepEqual(await readdir(join(team.root, "backups")), []);
});

test("a finished backup appears whole, in a new or an empty folder", async () => {
  const team = await dataFolder();
  const fresh = join(team.root, "backups", "fresh");
  const empty = join(team.root, "backups", "empty");
  await mkdir(empty, { recursive: true });
  for (const target of [fresh, empty]) {
    await backUpTeam(team.data, target, team.store, plainCopy(team.data));
    assert.deepEqual((await readdir(target)).sort(), [
      "conotes.db",
      "secret",
      "workspaces",
    ]);
  }
  assert.deepEqual((await readdir(join(team.root, "backups"))).sort(), [
    "empty",
    "fresh",
  ]);
  await assert.rejects(
    backUpTeam(team.data, fresh, team.store, plainCopy(team.data)),
    /new or empty folder/,
  );
});
