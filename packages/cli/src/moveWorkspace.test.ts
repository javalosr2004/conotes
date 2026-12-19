import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { createServer, request } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { workspaceRefSchema } from "@conotes/protocol";
import type { WorkspaceMove } from "@conotes/protocol";
import { loadConnection, loadConnections } from "@conotes/runtime";
import { localPerson, statePath } from "@conotes/server";
import { Tab } from "./testing/agentTabs";
import {
  approve,
  eventually,
  startRemoteTeam,
  writeFiles,
} from "./testing/remoteTeam";
import type { RemoteTeam } from "./testing/remoteTeam";
import { serverIn, startHome } from "./testing/teamHome";
import type { Home } from "./testing/teamHome";

const pageId = randomUUID();

async function localGarden(
  home: Home,
): Promise<{ folder: string; workspaceId: string }> {
  const folder = join(home.home, "Garden");
  await mkdir(folder);
  await writeFiles(folder, {
    "Beds.md": `---\nid: ${pageId}\n---\n\n# Beds\n\nTulips\n`,
    "Beds/North.md": "North\n",
    ".conotes/jobs/water.md": "Water the beds\n",
    "photo.bin": Buffer.from([0, 1, 2, 255]),
    ".env": "SECRET=1",
    ".gitignore": "private/\n",
    "private/diary.md": "Mine\n",
    [`.conotes/threads/${pageId}.json`]: JSON.stringify({
      threads: [
        {
          id: randomUUID(),
          anchor: { quote: "Tulips", before: "", after: "" },
          resolved: false,
          comments: [
            {
              id: randomUUID(),
              author: { kind: "person", ...localPerson },
              body: "Plant in autumn",
              createdAt: "2026-01-01T00:00:00.000Z",
            },
          ],
        },
      ],
    }),
  });
  const opened = await home.post("/api/home/open", { folder });
  return {
    folder,
    workspaceId: workspaceRefSchema.parse(await opened.json()).workspaceId,
  };
}

async function moveIn(
  home: Home,
  state: WorkspaceMove["state"],
): Promise<WorkspaceMove> {
  let found: WorkspaceMove | undefined;
  await eventually(async () => {
    found = (await home.view()).moves[0];
    return found?.state === state;
  }, `the move to be ${state}`);
  if (found === undefined) throw new Error("No move");
  return found;
}

async function moveToApprove(
  home: Home,
): Promise<Extract<WorkspaceMove, { state: "approving" }>> {
  const move = await moveIn(home, "approving");
  if (move.state !== "approving") throw new Error("not approving");
  return move;
}

function approveMove(
  team: RemoteTeam,
  code: string,
): ReturnType<typeof approve> {
  return team.call(
    "/api/pairing/approve",
    { code, workspaceIds: [] },
    team.ownerCookie,
  );
}

async function gone(path: string): Promise<boolean> {
  return access(path).then(
    () => false,
    () => true,
  );
}

test("a local workspace moves to a server with its comments, and this computer joins it", async () => {
  const team = await startRemoteTeam({});
  const home = await startHome(team);
  const { folder, workspaceId } = await localGarden(home);
  const server = new URL(team.url).origin;
  const asked = await home.post("/api/home/moves", { workspaceId, server });
  assert.equal(asked.status, 200);
  const approving = await moveToApprove(home);
  assert.deepEqual(home.opened, [approving.link]);
  const twice = await home.post("/api/home/moves", { workspaceId, server });
  assert.equal(twice.status, 409);
  assert.equal((await approveMove(team, approving.code)).status, 200);
  const moved = await moveIn(home, "moved");
  assert.equal(moved.state === "moved" && moved.synced, true);

  const view = await home.view();
  assert.deepEqual(view.workspaces, []);
  const joined = await serverIn(home, "joined");
  if (joined.state !== "joined") throw new Error("not joined");
  assert.equal(joined.workspaceId, workspaceId);
  assert.equal(joined.workspaceName, "Garden");

  const there = join(team.root, "data", "workspaces", workspaceId);
  assert.match(await readFile(join(there, "Beds.md"), "utf8"), /Tulips/);
  assert.equal(await readFile(join(there, "Beds/North.md"), "utf8"), "North\n");
  assert.deepEqual(
    [...(await readFile(join(there, "photo.bin")))],
    [0, 1, 2, 255],
  );
  assert.equal(await gone(join(there, ".env")), true);
  assert.equal(await gone(join(there, "private")), true);
  const threads = await readFile(
    statePath(there, "threads", `${pageId}.json`),
    "utf8",
  );
  assert.match(threads, /Plant in autumn/);
  assert.match(threads, /"name": "Ana"/);

  const connection = await loadConnection(home.home, team.url);
  assert.equal(connection?.folder, await realpath(folder));
  const tab = Tab.connect(team.url, team.ownerCookie, team.sockets);
  await tab.wait("workspaces.listed");
  await tab.join(workspaceId);
  const tree = await tab.wait("workspace.joined");
  assert.deepEqual(tree.tree.map((entry) => entry.path).toSorted(), [
    "Beds.md",
    "Beds/North.md",
    "photo.bin",
  ]);
  tab.send({ type: "page.rename", path: "Beds/North.md", title: "South" });
  await eventually(
    async () =>
      (await gone(join(folder, "Beds/North.md"))) &&
      !(await gone(join(folder, "Beds/South.md"))),
    "the server's change to reach the folder",
  );
  await writeFile(join(folder, "New.md"), "Written here\n");
  await eventually(
    async () => !(await gone(join(there, "New.md"))),
    "the folder's change to reach the server",
  );
  assert.equal(await readFile(join(folder, ".env"), "utf8"), "SECRET=1");
  assert.equal(await gone(join(folder, ".conotes", "jobs")), true);
  assert.equal(
    await readFile(join(folder, ".conotes-before-move/jobs/water.md"), "utf8"),
    "Water the beds\n",
  );
  const reopened = await home.post("/api/home/open", { folder });
  assert.equal(reopened.status, 409);

  await home.post("/api/home/moves/clear", { workspaceId });
  assert.deepEqual((await home.view()).moves, []);
});

test("a second workspace on the same server syncs beside the first, with its own settings", async () => {
  const team = await startRemoteTeam({ "Plan.md": "# Plan\n" });
  const home = await startHome(team);
  await home.post("/api/home/servers", { server: team.url, mode: "remote" });
  const pairing = await serverIn(home, "approving");
  if (pairing.state !== "approving") throw new Error("not approving");
  await approve(team, team.ownerCookie, pairing);
  await serverIn(home, "joined");
  const { folder, workspaceId } = await localGarden(home);
  const server = new URL(team.url).origin;
  await home.post("/api/home/servers/settings", {
    server,
    settings: { shared: true },
  });
  await home.post("/api/home/moves", { workspaceId, server });
  await approveMove(team, (await moveToApprove(home)).code);
  const moved = await moveIn(home, "moved");
  assert.equal(moved.state === "moved" && moved.synced, true);

  const address = `${server}/w/${workspaceId}`;
  const shared = async (): Promise<[string, string, boolean][]> =>
    (await home.view()).servers.flatMap((item) =>
      item.state === "joined" && item.online
        ? [[item.address, item.workspaceId, item.settings.shared]]
        : [],
    );
  await eventually(
    async () => (await shared()).length === 2,
    "both workspaces to be connected",
  );
  assert.deepEqual(await shared(), [
    [server, team.workspaceId, true],
    [address, workspaceId, false],
  ]);

  const left = await home.post("/api/home/servers/leave", { server: address });
  assert.equal(left.status, 200);
  assert.deepEqual(await shared(), [[server, team.workspaceId, true]]);
  const reopened = await home.post("/api/home/open", { folder });
  assert.equal(reopened.status, 200);
  assert.equal(await gone(join(folder, ".conotes", "jobs", "water.md")), true);
});

test("two workspaces moved at the same moment both stay synced", async () => {
  const team = await startRemoteTeam({});
  const home = await startHome(team);
  const server = new URL(team.url).origin;
  const garden = await localGarden(home);
  const kitchen = workspaceRefSchema.parse(
    await (
      await home.post("/api/home/workspaces", {
        name: "Kitchen",
        location: join(home.home, "CoNotes"),
      })
    ).json(),
  );
  const ids = [garden.workspaceId, kitchen.workspaceId];
  for (const workspaceId of ids) {
    await home.post("/api/home/moves", { workspaceId, server });
  }
  const codes = (await home.view()).moves.flatMap((move) =>
    move.state === "approving" ? [move.code] : [],
  );
  assert.equal(codes.length, 2);
  await Promise.all(codes.map((code) => approveMove(team, code)));
  await eventually(
    async () =>
      (await home.view()).servers.filter(
        (item) => item.state === "joined" && item.online,
      ).length === 2,
    "both to be connected",
  );
  const kept = Object.values(await loadConnections(home.home));
  assert.deepEqual(
    kept.map((item) => item.workspaceId).toSorted(),
    ids.toSorted(),
  );
});

test("a cancelled or failed move leaves the workspace open here", async () => {
  const team = await startRemoteTeam({});
  const home = await startHome(team);
  const { workspaceId } = await localGarden(home);
  const server = new URL(team.url).origin;
  await home.post("/api/home/moves", { workspaceId, server });
  const { code } = await moveToApprove(home);
  await home.post("/api/home/moves/clear", { workspaceId });
  assert.deepEqual((await home.view()).moves, []);
  await approveMove(team, code);
  assert.equal(team.server.store.workspaces.get(workspaceId), null);

  await home.post("/api/home/moves", {
    workspaceId,
    server: "http://127.0.0.1:1",
  });
  await moveIn(home, "failed");
  const view = await home.view();
  assert.deepEqual(
    view.workspaces.map((workspace) => workspace.id),
    [workspaceId],
  );
  assert.notEqual(await home.app.runtimeOf(workspaceId), null);
});

async function forgetfulProxy(
  team: RemoteTeam,
  losing: () => Promise<boolean>,
): Promise<string> {
  const target = new URL(team.url);
  const proxy = createServer((incoming, outgoing) => {
    const onward = request(
      {
        host: target.hostname,
        port: target.port,
        path: incoming.url,
        method: incoming.method,
        headers: incoming.headers,
      },
      (answer) => {
        const pass = (): void => {
          outgoing.writeHead(answer.statusCode ?? 500, answer.headers);
          answer.pipe(outgoing);
        };
        if (incoming.url !== "/api/move/finish") {
          pass();
          return;
        }
        void losing().then((lost) => {
          if (lost) outgoing.destroy();
          else pass();
        });
      },
    );
    incoming.pipe(onward);
  });
  await new Promise<void>((done) => {
    proxy.listen(0, "127.0.0.1", done);
  });
  team.cleanups.push(async () => {
    proxy.closeAllConnections();
    await new Promise((done) => proxy.close(done));
  });
  const address = proxy.address();
  const port = typeof address === "object" ? (address?.port ?? 0) : 0;
  return `http://127.0.0.1:${String(port)}`;
}

test("a move whose last answer is lost asks again, and can no longer be cancelled", async () => {
  const team = await startRemoteTeam({});
  const home = await startHome(team);
  const { workspaceId } = await localGarden(home);
  const cancels: number[] = [];
  const server = await forgetfulProxy(team, async () => {
    if (cancels.length === 2) return false;
    const refused = await home.post("/api/home/moves/clear", { workspaceId });
    cancels.push(refused.status);
    return true;
  });
  await home.post("/api/home/moves", { workspaceId, server });
  await approveMove(team, (await moveToApprove(home)).code);
  await moveIn(home, "moved");
  assert.deepEqual(cancels, [409, 409]);
  assert.deepEqual((await home.view()).workspaces, []);
  assert.notEqual(team.server.store.workspaces.get(workspaceId), null);
});
