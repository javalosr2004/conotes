import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { ana, openTempStore } from "../testing/tempStore";
import { migrations } from "./migrations";
import { openStore } from "./store";
import { WorkspaceNameTaken } from "./workspaces";

test("a server's teamspace names are unique, ignoring case and spaces", async () => {
  const { store } = await openTempStore();
  store.accounts.setSetupCode("code");
  const owner = store.accounts.completeSetup("code", ana);
  assert.ok(typeof owner !== "string");
  store.workspaces.create("Plans", owner.id);
  for (const name of ["Plans", " plans ", "PLANS", "Private", "private"]) {
    assert.throws(
      () => store.workspaces.create(name, owner.id),
      (error) =>
        error instanceof WorkspaceNameTaken &&
        error.message.startsWith("There is already a teamspace called"),
      name,
    );
  }
  store.workspaces.create("Plans 2", owner.id);
  assert.deepEqual(
    store.workspaces.all().map((workspace) => workspace.name),
    ["Private", "Plans", "Plans 2"],
  );
});

test("upgrading a server renames later teamspaces that share a name", async () => {
  const { folder } = await openTempStore();
  const path = join(folder, "older.db");
  const older = new DatabaseSync(path);
  const before = migrations.findIndex((step) => typeof step === "function");
  for (const step of migrations.slice(0, before)) {
    if (typeof step === "string") older.exec(step);
  }
  const insert = older.prepare(
    "INSERT INTO workspaces (id, name, private_to, created_at) VALUES (?, ?, NULL, ?)",
  );
  insert.run("w1", "Plans", 1);
  insert.run("w2", "plans", 2);
  insert.run("w3", "Plans 2", 3);
  insert.run("w4", "Private", 4);
  insert.run("w5", "Notes", 5);
  older.exec(`PRAGMA user_version = ${String(before)}`);
  older.close();
  const store = await openStore(path);
  assert.deepEqual(
    store.workspaces.all().map((workspace) => [workspace.id, workspace.name]),
    [
      ["w1", "Plans"],
      ["w2", "plans 2"],
      ["w3", "Plans 2 2"],
      ["w4", "Private 2"],
      ["w5", "Notes"],
    ],
  );
  store.close();
  const reader = new DatabaseSync(path);
  assert.throws(
    () =>
      reader
        .prepare(
          "INSERT INTO workspaces (id, name, private_to, created_at) VALUES ('w6', ' NOTES ', NULL, 6)",
        )
        .run(),
    /UNIQUE/,
  );
  reader.close();
});
