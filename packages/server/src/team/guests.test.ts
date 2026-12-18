import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, symlink } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { FakeRuntime } from "../testing/fakeRuntime";
import { openTab } from "../testing/socketTab";
import type { Tab } from "../testing/socketTab";
import { pageIdAt } from "../testing/testClient";
import { eventually } from "../testing/workspaceFolder";
import {
  joinedTab,
  member,
  refusal,
  signUpOwner,
  startTestTeam,
  teamspace,
} from "../testing/testTeam";
import type { TestTeam } from "../testing/testTeam";

const files: Record<string, string> = {
  "Welcome.md": "Hello\n",
  "Roadmap.md": "## Q1\n\nShip it.\n",
  "Roadmap/Q1 plan.md": "Plan.\n",
  "Roadmap/board.html": "<p>Board</p>",
  "Roadmap/chart.svg": "<svg></svg>\n",
  "Secret.md": "Only for members.\n",
};

async function teamWithPages(): Promise<{
  team: TestTeam;
  workspaceId: string;
  ana: Tab;
  page: (path: string) => string;
}> {
  const team = await startTestTeam();
  const cookie = await signUpOwner(team);
  const workspaceId = await teamspace(team, cookie, files);
  const ana = await joinedTab(team, cookie, workspaceId, "ana");
  const host = await team.server.workspace(workspaceId);
  return { team, workspaceId, ana, page: (path) => pageIdAt(host, path) };
}

test("a share link can be copied again, is never stored, and opens only its pages", async () => {
  const { team, workspaceId, ana, page } = await teamWithPages();
  const roadmap = page("Roadmap.md");
  ana.send({ v: 1, type: "link.create", pageId: roadmap, role: "viewer" });
  const { linkId, token } = await ana.next("link.created");
  const listed = await ana.next("access.changed");
  assert.deepEqual(listed.links, [
    { id: linkId, pageId: roadmap, role: "viewer", token },
  ]);
  ana.send({ v: 1, type: "access.list" });
  assert.equal((await ana.next("access.changed")).links[0]?.token, token);
  const database = await readFile(join(team.data, "conotes.db"));
  const journal = await readFile(join(team.data, "conotes.db-wal"));
  assert.equal(Buffer.concat([database, journal]).includes(token), false);
  const forged = await team.call("/api/links/preview", {
    linkId,
    token: token.replace(/^./, (first) => (first === "A" ? "B" : "A")),
  });
  assert.equal(forged.status, 410);
  const preview = await team.call("/api/links/preview", { linkId, token });
  assert.deepEqual(preview.body, { pageTitle: "Roadmap", role: "viewer" });
  const joined = await team.call("/api/links/join", {
    linkId,
    token,
    name: "Visitor",
  });
  assert.equal(joined.body.kind, "guest");
  const cookie = joined.cookie ?? "";
  const guest = await openTab(team.url, cookie);
  assert.deepEqual(
    (await guest.next("workspaces.listed")).workspaces.map((item) => item.id),
    [workspaceId],
  );
  guest.send({ v: 1, type: "workspace.join", workspaceId, clientId: "guest" });
  const tree = (await guest.next("workspace.joined")).tree;
  assert.deepEqual(tree.map((entry) => entry.path).sort(), [
    "Roadmap.md",
    "Roadmap/Q1 plan.md",
    "Roadmap/board.html",
    "Roadmap/chart.svg",
  ]);
  assert.deepEqual(await guest.next("myAccess.changed"), {
    v: 1,
    type: "myAccess.changed",
    role: null,
    pages: [{ pageId: roadmap, role: "viewer" }],
  });
  assert.equal(
    await refusal(guest, {
      v: 1,
      type: "page.subscribe",
      pageId: page("Secret.md"),
    }),
    "not-found",
  );
  guest.send({ v: 1, type: "page.subscribe", pageId: roadmap });
  const { version } = await guest.next("page.snapshot");
  assert.equal(
    await refusal(guest, {
      v: 1,
      type: "page.steps",
      pageId: roadmap,
      version,
      clientId: "guest",
      steps: [{ stepType: "replace", from: 1, to: 1 }],
    }),
    "forbidden",
  );
  for (const message of [
    { v: 1, type: "favorite.set", pageId: roadmap, favorite: true },
    {
      v: 1,
      type: "chat.create",
      chatId: randomUUID(),
      agent: { runtimeId: "mac", agent: "fake" },
    },
    { v: 1, type: "trash.list" },
  ] as const) {
    assert.equal(await refusal(guest, message), "forbidden", message.type);
  }
  for (const [query, titles] of [
    ["Plan", ["Q1 plan"]],
    ["Only", []],
  ] as const) {
    guest.send({ v: 1, type: "search.query", query });
    const { results } = await guest.next("search.results");
    assert.deepEqual(
      results.map((result) => result.title),
      titles,
    );
  }
  const file = (path: string, as: string | null) =>
    fetch(`${team.url}/files/${workspaceId}/${path}`, {
      headers: as === null ? {} : { Cookie: as },
    }).then((response) => response.status);
  const path = "Roadmap/board.html";
  const storage = { v: 1, type: "storage.request", path } as const;
  ana.send({
    ...storage,
    id: randomUUID(),
    operation: { op: "set", key: "card", json: "1" },
  });
  const saved = await ana.next("storage.result");
  assert.ok("json" in saved.result);
  guest.send({ ...storage, id: randomUUID(), operation: { op: "read" } });
  assert.deepEqual((await guest.next("storage.result")).result, saved.result);
  guest.send({
    ...storage,
    id: randomUUID(),
    operation: { op: "delete", key: "card" },
  });
  assert.deepEqual((await guest.next("storage.result")).result, {
    error: "You can only read here",
  });
  assert.equal(await file("Roadmap/chart.svg", cookie), 200);
  assert.equal(await file("Welcome.md", cookie), 404);
  assert.equal(await file("Roadmap/chart.svg", null), 404);
  ana.send({
    v: 1,
    type: "page.create",
    pageId: randomUUID(),
    parent: null,
    title: "Hidden",
  });
  ana.send({
    v: 1,
    type: "page.create",
    pageId: randomUUID(),
    parent: "Roadmap.md",
    title: "Shown",
  });
  await eventually(() => JSON.stringify(guest.messages).includes("Shown"));
  assert.equal(JSON.stringify(guest.messages).includes("Hidden"), false);
});

async function guestOn(
  team: TestTeam,
  ana: Tab,
  workspaceId: string,
  pageId: string,
): Promise<{ guest: Tab; cookie: string }> {
  ana.send({ v: 1, type: "link.create", pageId, role: "viewer" });
  const { linkId, token } = await ana.next("link.created");
  const joined = await team.call("/api/links/join", {
    linkId,
    token,
    name: "Visitor",
  });
  const cookie = joined.cookie ?? "";
  const guest = await openTab(team.url, cookie);
  await guest.next("workspaces.listed");
  guest.send({ v: 1, type: "workspace.join", workspaceId, clientId: "guest" });
  await guest.next("workspace.joined");
  return { guest, cookie };
}

test("a guest stops receiving a page once it moves out of the shared page", async () => {
  const { team, workspaceId, ana, page } = await teamWithPages();
  const plan = page("Roadmap/Q1 plan.md");
  const { guest } = await guestOn(team, ana, workspaceId, page("Roadmap.md"));
  guest.send({ v: 1, type: "page.subscribe", pageId: plan });
  await guest.next("page.snapshot");
  ana.send({ v: 1, type: "page.subscribe", pageId: plan });
  const { version } = await ana.next("page.snapshot");
  ana.send({
    v: 1,
    type: "page.move",
    path: "Roadmap/Q1 plan.md",
    parent: null,
    index: 0,
  });
  const gone = await guest.next("page.gone");
  assert.deepEqual(
    { pageId: gone.pageId, reason: gone.reason },
    { pageId: plan, reason: "unshared" },
  );
  const seen = guest.messages.length;
  assert.equal(
    await refusal(guest, { v: 1, type: "history.list", pageId: plan }),
    "not-found",
  );
  ana.send({
    v: 1,
    type: "page.steps",
    pageId: plan,
    version,
    clientId: "ana",
    steps: [
      {
        stepType: "replace",
        from: 1,
        to: 1,
        slice: { content: [{ type: "text", text: "Private " }] },
      },
    ],
  });
  await ana.next("page.steps");
  ana.send({
    v: 1,
    type: "comment.create",
    pageId: plan,
    threadId: randomUUID(),
    commentId: randomUUID(),
    anchor: { quote: "Plan", before: "", after: "." },
    body: "Members only",
    toAgent: null,
  });
  await ana.next("thread.changed");
  await new Promise((done) => setTimeout(done, 200));
  assert.deepEqual(
    guest.messages
      .slice(seen)
      .filter(
        (message) =>
          "pageId" in message &&
          message.pageId === plan &&
          message.type !== "error",
      ),
    [],
  );
});

test("files are served by where they really are", async () => {
  const { team, workspaceId, ana, page } = await teamWithPages();
  const { cookie } = await guestOn(team, ana, workspaceId, page("Roadmap.md"));
  const folder = join(team.data, "workspaces", workspaceId);
  await symlink(join(folder, "Secret.md"), join(folder, "Roadmap/secret.txt"));
  await symlink(join(folder, "Roadmap/chart.svg"), join(folder, "chart.svg"));
  const file = (path: string) =>
    fetch(`${team.url}/files/${workspaceId}/${path}`, {
      headers: { Cookie: cookie },
    }).then((response) => response.status);
  assert.equal(await file("Roadmap/secret.txt"), 404);
  assert.equal(await file("chart.svg"), 200);
});

test("revoking a link ends its guests' sessions", async () => {
  const { team, ana, workspaceId, page } = await teamWithPages();
  ana.send({
    v: 1,
    type: "link.create",
    pageId: page("Roadmap.md"),
    role: "commenter",
  });
  const { linkId, token } = await ana.next("link.created");
  const joined = await team.call("/api/links/join", {
    linkId,
    token,
    name: "Visitor",
  });
  const cookie = joined.cookie ?? "";
  const guest = await joinedTab(team, cookie, workspaceId, "guest");
  const embed = await fetch(
    `${team.url}/files/${workspaceId}/Roadmap/board.html?embed`,
    { headers: { Cookie: cookie } },
  );
  assert.equal(embed.status, 200);
  const image = new URL("chart.svg", embed.url);
  assert.equal((await fetch(image)).status, 200);
  ana.send({ v: 1, type: "link.revoke", linkId });
  assert.equal(await guest.closed, 4003);
  assert.equal((await fetch(image)).status, 404);
  assert.equal(
    (await team.call("/api/session", undefined, cookie)).body.kind,
    "signed-out",
  );
  await assert.rejects(openTab(team.url, cookie), /401/);
  const preview = await team.call("/api/links/preview", { linkId, token });
  assert.equal(preview.body.code, "expired");
});

test("agents act with the role of the person who started the turn", async () => {
  const { team, workspaceId, ana, page } = await teamWithPages();
  const viewer = await member(team, ana, "viewer", {
    name: "Ben",
    email: "ben@example.com",
  });
  const editor = await member(team, ana, "editor", {
    name: "Cy",
    email: "cy@example.com",
  });
  ana.send({
    v: 1,
    type: "grant.set",
    pageId: page("Roadmap.md"),
    userId: editor.userId,
    role: "viewer",
  });
  await ana.next("access.changed");
  const host = await team.server.workspace(workspaceId);
  const write = async (
    person: { cookie: string; userId: string },
    path: string,
  ): Promise<{ role: string; result: string }> => {
    const runtime = await FakeRuntime.attach(
      host,
      { userId: person.userId, name: "Someone" },
      `mac-${person.userId}-${path}`,
    );
    const tab = await joinedTab(team, person.cookie, workspaceId, randomUUID());
    const chatId = randomUUID();
    const turnId = randomUUID();
    tab.send({
      v: 1,
      type: "chat.create",
      chatId,
      agent: { runtimeId: runtime.id, agent: "fake" },
    });
    tab.send({
      v: 1,
      type: "chat.send",
      chatId,
      turnId,
      text: "Go",
      context: null,
    });
    const started = await runtime.waitFor("turn.start");
    await runtime.receive({
      v: 1,
      type: "file.changed",
      path,
      baseVersion: null,
      content: "Written by an agent.\n",
      before: files[path] ?? "",
      by: { chatId, turnId, editId: "write" },
    });
    const result = await runtime.waitFor("file.result");
    return { role: started.role, result: result.result.kind };
  };
  assert.deepEqual(await write(viewer, "Welcome.md"), {
    role: "viewer",
    result: "rejected",
  });
  assert.deepEqual(await write(editor, "Roadmap.md"), {
    role: "editor",
    result: "rejected",
  });
  assert.deepEqual(await write(editor, "Welcome.md"), {
    role: "editor",
    result: "applied",
  });
});

test("cookie-free embeds grant only the app and nearby media until expiry", async () => {
  const team = await startTestTeam();
  const cookie = await signUpOwner(team);
  const id = await teamspace(team, cookie, {
    ...files,
    "other.png": "outside",
    "Roadmap/other.html": "other",
    "Roadmap/sub/clip.mp4": "video",
    "Roadmap/chart.data.json": "{}",
  });
  const folder = join(team.data, "workspaces", id);
  await symlink(join(folder, "Secret.md"), join(folder, "Roadmap/alias.png"));
  const app = await fetch(
    `${team.url}/files/${id}/Roadmap/board.html?embed&bridge=x`,
    { headers: { Cookie: cookie } },
  );
  assert.equal(app.status, 200);
  assert.match(app.url, /bridge=x/);
  const status = async (path: string) =>
    (await fetch(new URL(path, app.url))).status;
  assert.equal(await status(app.url), 200);
  assert.equal(await status("chart.svg"), 200);
  assert.equal(await status("sub/clip.mp4"), 200);
  for (const path of [
    "alias.png",
    "../other.png",
    "other.html",
    "chart.data.json",
    "Q1%20plan.md",
    app.url.replace("/apps/", "/apps/x"),
  ])
    assert.equal(await status(path), 404, path);
  team.clock.time += 13 * 60 * 60_000;
  assert.equal(await status("chart.svg"), 404);
});
