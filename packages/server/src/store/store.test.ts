import assert from "node:assert/strict";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { ana, openTempStore } from "../testing/tempStore";
import { hashToken, newToken } from "./database";
import { migrations } from "./migrations";
import { openStore } from "./store";

async function modeOf(path: string): Promise<number> {
  return (await stat(path)).mode & 0o777;
}

test("the database is one WAL file readable only by its owner", async () => {
  const { store, folder, path } = await openTempStore();
  store.accounts.setSetupCode("first-run-code");
  const files = (await readdir(folder)).filter((name) =>
    name.startsWith("conotes.db"),
  );
  assert.deepEqual(files.sort(), [
    "conotes.db",
    "conotes.db-shm",
    "conotes.db-wal",
  ]);
  for (const name of files)
    assert.equal(await modeOf(join(folder, name)), 0o600);
  const reader = new DatabaseSync(path, { readOnly: true });
  assert.deepEqual(
    { ...reader.prepare("PRAGMA journal_mode").get() },
    { journal_mode: "wal" },
  );
  reader.close();
});

test("opening again keeps the data and applies no migration twice", async () => {
  const { store, path } = await openTempStore();
  store.accounts.setSetupCode("code");
  const user = store.accounts.completeSetup("code", ana);
  assert.notEqual(typeof user, "string");
  const again = await openStore(path);
  assert.equal(again.accounts.needsSetup(), false);
  again.close();
  const reader = new DatabaseSync(path, { readOnly: true });
  assert.deepEqual(
    { ...reader.prepare("PRAGMA user_version").get() },
    { user_version: migrations.length },
  );
  reader.close();
});

test("a database from a newer version is refused", async () => {
  const { folder } = await openTempStore();
  const path = join(folder, "newer.db");
  const newer = new DatabaseSync(path);
  newer.exec("PRAGMA user_version = 99");
  newer.close();
  await assert.rejects(openStore(path), /newer version/);
});

test("no secret is stored in the clear", async () => {
  const { store, folder, path } = await openTempStore();
  store.accounts.setSetupCode("setup-code-4f9a2c");
  const user = store.accounts.completeSetup("setup-code-4f9a2c", ana);
  assert.ok(typeof user !== "string");
  const workspace = store.workspaces.create("Team notes", user.id);
  const secrets = ["setup-code-4f9a2c", store.accounts.startSession(user.id)];
  const invitation = store.sharing.invite({
    workspaceId: workspace.id,
    role: "editor",
    email: null,
    invitedBy: user.id,
  });
  assert.ok(typeof invitation !== "string");
  secrets.push(invitation.token);
  const paired = store.runtimes.pair({
    ownerId: user.id,
    workspaceId: workspace.id,
    name: "MacBook",
    publicKey: "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE",
    computerHash: null,
  });
  assert.ok(typeof paired !== "string");
  secrets.push(paired.token);
  const bytes = Buffer.concat(
    await Promise.all(
      ["", "-wal"].map((suffix) => readFile(`${path}${suffix}`)),
    ),
  );
  for (const secret of secrets) {
    assert.equal(bytes.includes(secret), false, secret);
  }
  const copy = join(folder, "copy.db");
  await store.backup(copy);
  const copied = await readFile(copy);
  for (const secret of secrets) assert.equal(copied.includes(secret), false);
  assert.ok(store.accounts.session(secrets[1] ?? ""));
});

test("a backup is a consistent copy that opens as a store", async () => {
  const { store, folder } = await openTempStore();
  store.accounts.setSetupCode("code");
  const user = store.accounts.completeSetup("code", ana);
  assert.ok(typeof user !== "string");
  const token = store.accounts.startSession(user.id);
  const workspace = store.workspaces.create("Team notes", user.id);
  const copy = join(folder, "backup.db");
  await store.backup(copy);
  assert.equal(await modeOf(copy), 0o600);
  const restored = await openStore(copy);
  assert.deepEqual(restored.accounts.session(token), {
    kind: "user",
    user: { ...user },
  });
  assert.deepEqual(
    restored.workspaces.of(user.id).map((entry) => entry.name),
    ["Private", workspace.name],
  );
  restored.close();
});

test("a backup never replaces an existing file", async () => {
  const { store, folder } = await openTempStore();
  const existing = join(folder, "keep.db");
  await writeFile(existing, "keep me");
  await assert.rejects(store.backup(existing), { code: "EEXIST" });
  assert.equal(await readFile(existing, "utf8"), "keep me");
});

test("computers connected before they could prove who they are stay connected after the upgrade", async () => {
  const { folder } = await openTempStore();
  const path = join(folder, "older.db");
  const older = new DatabaseSync(path);
  for (const step of migrations.slice(0, 3)) {
    if (typeof step === "string") older.exec(step);
    else step(older);
  }
  const tokens = [newToken(), newToken()];
  older.exec(`
    INSERT INTO users VALUES ('ana', 'ana@example.com', 'Ana', 'hash', 1);
    INSERT INTO workspaces (id, name, private_to, created_at)
      VALUES ('w1', 'Private', 'ana', 1);
    INSERT INTO members VALUES ('w1', 'ana', 'owner');
    PRAGMA user_version = 3;
  `);
  for (const [index, token] of tokens.entries()) {
    older
      .prepare(
        "INSERT INTO runtimes VALUES (?, ?, 'ana', 'w1', 'MacBook', 'key', 0, ?)",
      )
      .run(`r${String(index)}`, hashToken(token), index);
  }
  older.close();
  const store = await openStore(path);
  assert.deepEqual(
    tokens.map((token) => store.runtimes.byToken(token)?.id),
    ["r0", "r1"],
  );
  store.runtimes.recognise("r1", "computer");
  store.runtimes.forget("r0");
  assert.deepEqual(
    store.runtimes.inWorkspace("w1").map(({ id }) => id),
    ["r1"],
  );
  store.close();
});
