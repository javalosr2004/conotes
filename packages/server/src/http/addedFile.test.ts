import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, test } from "node:test";
import { homeOf } from "../testing/homeOf";
import { claimLocalKey } from "../testing/localKey";
import { openLocalTab } from "../testing/socketTab";
import { pageIdAt } from "../testing/testClient";
import {
  joinedTab,
  signUpOwner,
  startTestTeam,
  teamspace,
} from "../testing/testTeam";
import { makeWorkspace } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";
import { startServer } from "./startServer";

test("a file added on this computer gets a free name and needs the key", async () => {
  const folder = await makeWorkspace({
    "Garden.md": "# Garden\n",
    "Garden/photo.png": "first",
  });
  const host = await WorkspaceHost.open(folder);
  const server = await startServer({
    webAppFolder: folder,
    host: "127.0.0.1",
    port: 0,
    home: homeOf([host]),
    key: "files-test-key-0123456789",
  });
  after(async () => {
    await server.close();
    await host.close();
  });
  const key = await claimLocalKey(server.url);
  const tab = await openLocalTab(server.url, key);
  const listed = await tab.next("workspaces.listed");
  tab.close();
  const root = server.url + (listed.workspaces[0]?.filesRoot ?? "");
  const add = (path: string, headers: Record<string, string> = {}) =>
    fetch(root + path, {
      method: "POST",
      body: "new",
      headers: { "X-CoNotes-Key": key, ...headers },
    });
  const added = await Promise.all([
    add("Garden/photo.png"),
    add("Garden/photo.png"),
  ]);
  const paths = await Promise.all(
    added.map(async (reply) => JSON.stringify(await reply.json())),
  );
  assert.deepEqual(paths.sort(), [
    '{"path":"Garden/photo 2.png"}',
    '{"path":"Garden/photo 3.png"}',
  ]);
  assert.equal(
    await readFile(join(folder, "Garden/photo.png"), "utf8"),
    "first",
  );
  assert.equal(
    await readFile(join(folder, "Garden/photo 3.png"), "utf8"),
    "new",
  );
  assert.equal((await fetch(`${root}Garden/photo%202.png`)).status, 200);
  for (const [path, headers, status] of [
    ["a.png", { "X-CoNotes-Key": "wrong" }, 401],
    ["a.png", { Origin: "https://elsewhere.example" }, 401],
    ["Plan.md", {}, 400],
    [".conotes/a.png", {}, 400],
    ["..%2Fa.png", {}, 400],
  ] as const) {
    assert.equal((await add(path, headers)).status, status, path);
  }
  const big = await fetch(`${root}big.bin`, {
    method: "POST",
    body: Buffer.alloc(20 * 1024 * 1024 + 1),
    headers: { "X-CoNotes-Key": key },
  });
  assert.equal(big.status, 400);
});

test("on a team only people who can edit the page add files to it", async () => {
  const team = await startTestTeam();
  const owner = await signUpOwner(team);
  const workspaceId = await teamspace(team, owner, {
    "Roadmap.md": "Plan\n",
    "Secret.md": "Hidden\n",
  });
  const ana = await joinedTab(team, owner, workspaceId, "ana");
  const pageId = pageIdAt(
    await team.server.workspace(workspaceId),
    "Roadmap.md",
  );
  const guest = async (role: "viewer" | "editor"): Promise<string> => {
    ana.send({ v: 1, type: "link.create", pageId, role });
    const { linkId, token } = await ana.next("link.created");
    const joined = await team.call("/api/links/join", {
      linkId,
      token,
      name: role,
    });
    return joined.cookie ?? "";
  };
  const add = async (
    path: string,
    headers: Record<string, string>,
  ): Promise<number> =>
    (
      await fetch(`${team.url}/files/${workspaceId}/${path}`, {
        method: "POST",
        body: "png",
        headers,
      })
    ).status;
  const editor = await guest("editor");
  const viewer = await guest("viewer");
  assert.equal(await add("Roadmap/a.png", { Cookie: owner }), 200);
  assert.equal(await add("Roadmap/b.png", { Cookie: editor }), 200);
  assert.equal(await add("Secret/c.png", { Cookie: editor }), 403);
  assert.equal(await add("d.png", { Cookie: editor }), 403);
  assert.equal(await add("Roadmap/e.png", { Cookie: viewer }), 403);
  assert.equal(await add("Roadmap/f.png", {}), 404);
  assert.equal(
    await add("Roadmap/g.png", {
      Cookie: owner,
      Origin: "https://elsewhere.example",
    }),
    404,
  );
});
