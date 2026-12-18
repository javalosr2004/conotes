import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { test } from "node:test";
import { sessionSchema } from "@conotes/protocol";
import { fakeCatalog, sourceToolBridge } from "@conotes/runtime";
import { connect, mirrorFolderIn } from "./connect";
import { eventually, startRemoteTeam } from "./testing/remoteTeam";

const workspaceId = "8f0c2a4e-1b3d-4c5e-9f6a-7b8c9d0e1f2a";

test("a workspace name never leaves the mirror root", () => {
  const root = "/home/ana/CoNotes";
  const folderOf = (workspaceName: string): string =>
    relative(root, mirrorFolderIn(root, { workspaceId, workspaceName }));
  assert.equal(folderOf("Team notes"), "Team notes");
  assert.equal(folderOf("../Documents"), "-Documents");
  assert.equal(folderOf("a/b\\c"), "a-b-c");
  assert.equal(folderOf(".."), workspaceId);
  assert.equal(folderOf(" . "), workspaceId);
  assert.equal(folderOf("/"), "-");
  assert.equal(folderOf("bell\u0007"), "bell-");
});

test("the server refuses workspace names that are not one plain folder name", async () => {
  const team = await startRemoteTeam({});
  for (const name of ["../Documents", "a/b", "a\\b", ".hidden", "tab\tname"]) {
    const reply = await team.call(
      "/api/workspaces",
      { name },
      team.ownerCookie,
    );
    assert.equal(reply.status, 400, name);
  }
  const fine = await team.call(
    "/api/workspaces",
    { name: "Q1 plans: draft" },
    team.ownerCookie,
  );
  assert.equal(fine.status, 200);
});

test("a workspace already named ../Documents mirrors inside ~/CoNotes and uploads nothing from ~/Documents", async () => {
  const team = await startRemoteTeam({});
  const session = sessionSchema.parse(
    (await team.call("/api/session", undefined, team.ownerCookie)).body,
  );
  assert.ok(session.kind === "user");
  const escaping = team.server.store.workspaces.create(
    "../Documents",
    session.user.id,
  );
  const home = await mkdtemp(join(team.root, "home-"));
  const mirrorRoot = join(home, "CoNotes");
  await mkdir(join(home, "Documents"), { recursive: true });
  await writeFile(join(home, "Documents", "taxes.txt"), "private numbers\n");
  const connected = await connect({
    server: team.url,
    home,
    mirrorRoot,
    toolBridge: sourceToolBridge(),
    catalog: fakeCatalog({}, join(home, "agent-state")),
    pollMs: 20,
    settleMs: 30,
    showPairing: (prompt) => {
      void team.call(
        "/api/pairing/approve",
        { code: prompt.code, workspaceIds: [escaping.id] },
        team.ownerCookie,
      );
    },
  });
  team.cleanups.push(() => connected.close());
  await connected.mirror.ready();
  assert.equal(relative(mirrorRoot, connected.mirror.folder), "-Documents");
  const serverFolder = join(team.root, "data", "workspaces", escaping.id);
  await writeFile(join(connected.mirror.folder, "kept.txt"), "synced\n");
  await eventually(
    async () =>
      (await readFile(join(serverFolder, "kept.txt"), "utf8").catch(
        () => null,
      )) === "synced\n",
    "the mirror's own file upload",
  );
  assert.equal(
    await readFile(join(serverFolder, "taxes.txt"), "utf8").catch(() => null),
    null,
  );
});
