import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import type { ClientMessage } from "@conotes/protocol";
import { openTab } from "../testing/socketTab";
import type { Tab } from "../testing/socketTab";
import { pageIdAt } from "../testing/testClient";
import {
  joinedTab,
  member,
  refusal,
  signUpOwner,
  startTestTeam,
  teamspace,
} from "../testing/testTeam";
import type { TestTeam } from "../testing/testTeam";

const files = {
  "Welcome.md": "Hello\n",
  "Roadmap.md": "## Q1\n\nShip it.\n",
  "Roadmap/Q1 plan.md": "Plan.\n",
  "Roadmap/chart.svg": "<svg></svg>\n",
  "Secret.md": "Only for members.\n",
};

const ben = { name: "Ben", email: "ben@example.com" };
const cy = { name: "Cy", email: "cy@example.com" };

function typeAt(
  pageId: string,
  version: number,
  clientId: string,
): ClientMessage {
  return {
    v: 1,
    type: "page.steps",
    pageId,
    version,
    clientId,
    steps: [
      {
        stepType: "replace",
        from: 1,
        to: 1,
        slice: { content: [{ type: "text", text: "!" }] },
      },
    ],
  };
}

async function workspaceWithOwner(): Promise<{
  team: TestTeam;
  cookie: string;
  workspaceId: string;
  ana: Tab;
  page: (path: string) => Promise<string>;
}> {
  const team = await startTestTeam();
  const cookie = await signUpOwner(team);
  const workspaceId = await teamspace(team, cookie, files);
  const ana = await joinedTab(team, cookie, workspaceId, "ana");
  const host = await team.server.workspace(workspaceId);
  return {
    team,
    cookie,
    workspaceId,
    ana,
    page: (path) => Promise.resolve(pageIdAt(host, path)),
  };
}

async function opened(tab: Tab, pageId: string): Promise<number> {
  tab.send({ v: 1, type: "page.subscribe", pageId });
  return (await tab.next("page.snapshot")).version;
}

test("an invited editor joins once and edits live with the owner", async () => {
  const { team, cookie, workspaceId, ana, page } = await workspaceWithOwner();
  const listed = await openTab(team.url, cookie);
  const workspaces = (await listed.next("workspaces.listed")).workspaces;
  assert.deepEqual(
    workspaces.map((item) => [item.name, item.private]),
    [
      ["Private", true],
      ["Team notes", false],
    ],
  );
  const privateId = workspaces[0]?.id ?? "";
  const own = await joinedTab(team, cookie, privateId, "ana-private");
  assert.equal(
    await refusal(own, {
      v: 1,
      type: "invitation.create",
      role: "editor",
      email: null,
    }),
    "forbidden",
  );
  ana.send({ v: 1, type: "invitation.create", role: "editor", email: null });
  const { token } = await ana.next("invitation.created");
  const access = await ana.next("access.changed");
  assert.equal(JSON.stringify(access).includes(token), false);
  const preview = await team.call("/api/invitations/preview", { token });
  assert.deepEqual(preview.body, {
    workspaceName: "Team notes",
    role: "editor",
    invitedBy: "Ana",
  });
  const joined = await team.call("/api/invitations/accept", {
    token,
    account: { ...ben, password: "a long password" },
  });
  assert.deepEqual(joined.body, { workspaceId });
  const reused = await team.call("/api/invitations/accept", {
    token,
    account: { ...cy, password: "a long password" },
  });
  assert.equal(reused.body.code, "expired");
  const benTab = await joinedTab(team, joined.cookie ?? "", workspaceId, "ben");
  assert.deepEqual(
    benTab.messages.find((m) => m.type === "myAccess.changed"),
    {
      v: 1,
      type: "myAccess.changed",
      role: "editor",
      pages: [],
    },
  );
  const roadmap = await page("Roadmap.md");
  const version = await opened(ana, roadmap);
  await opened(benTab, roadmap);
  benTab.send(typeAt(roadmap, version, "ben"));
  const steps = await ana.next("page.steps");
  assert.deepEqual([steps.clientId, steps.version], ["ben", version]);
  ana.send({ v: 1, type: "access.list" });
  const members = (await ana.next("access.changed")).members;
  assert.deepEqual(
    members.map((item) => [item.name, item.role]),
    [
      ["Ana", "owner"],
      ["Ben", "editor"],
    ],
  );
});

test("roles hold on every message: a viewer only reads, a commenter only comments", async () => {
  const { team, workspaceId, ana, page } = await workspaceWithOwner();
  const viewer = await member(team, ana, "viewer", ben);
  const commenter = await member(team, ana, "commenter", cy);
  const roadmap = await page("Roadmap.md");
  const viewing = await joinedTab(team, viewer.cookie, workspaceId, "ben");
  const commenting = await joinedTab(team, commenter.cookie, workspaceId, "cy");
  const version = await opened(viewing, roadmap);
  await opened(commenting, roadmap);
  await opened(ana, roadmap);
  const comment = (commentId: string): ClientMessage => ({
    v: 1,
    type: "comment.create",
    pageId: roadmap,
    threadId: randomUUID(),
    commentId,
    anchor: { quote: "Ship", before: "Q1\n\n", after: " it." },
    body: "Sounds good",
    toAgent: null,
  });
  for (const tab of [viewing, commenting]) {
    assert.equal(
      await refusal(
        tab,
        typeAt(roadmap, version, tab === viewing ? "ben" : "cy"),
      ),
      "forbidden",
    );
    for (const message of [
      {
        v: 1,
        type: "page.create",
        pageId: randomUUID(),
        parent: null,
        title: "New",
      },
      { v: 1, type: "page.rename", path: "Roadmap.md", title: "Plans" },
      { v: 1, type: "page.trash", path: "Welcome.md" },
      { v: 1, type: "trash.list" },
      { v: 1, type: "history.restore", pageId: roadmap, entryId: "x" },
      { v: 1, type: "access.list" },
      { v: 1, type: "link.create", pageId: roadmap, role: "viewer" },
    ] as const) {
      assert.equal(await refusal(tab, message), "forbidden", message.type);
    }
  }
  assert.equal(await refusal(viewing, comment(randomUUID())), "forbidden");
  const commentId = randomUUID();
  commenting.send(comment(commentId));
  const thread = await ana.next("thread.changed");
  assert.equal(thread.thread.comments[0]?.id, commentId);
  viewing.send({ v: 1, type: "history.list", pageId: roadmap });
  assert.equal((await viewing.next("history.listed")).pageId, roadmap);
  ana.send({
    v: 1,
    type: "member.setRole",
    userId: viewer.userId,
    role: "editor",
  });
  assert.equal((await viewing.next("myAccess.changed")).role, "editor");
  viewing.send(typeAt(roadmap, version, "ben"));
  assert.equal((await ana.next("page.steps")).clientId, "ben");
  ana.send({ v: 1, type: "member.remove", userId: viewer.userId });
  assert.equal(await viewing.closed, 4003);
  const again = await openTab(team.url, viewer.cookie);
  assert.deepEqual(
    (await again.next("workspaces.listed")).workspaces.map((item) => item.name),
    ["Private"],
  );
  assert.equal(
    await refusal(again, {
      v: 1,
      type: "workspace.join",
      workspaceId,
      clientId: "ben-again",
    }),
    "not-found",
  );
});

test("the nearest page rule up the tree wins", async () => {
  const { team, workspaceId, ana, page } = await workspaceWithOwner();
  const editor = await member(team, ana, "editor", ben);
  const roadmap = await page("Roadmap.md");
  const plan = await page("Roadmap/Q1 plan.md");
  const welcome = await page("Welcome.md");
  const tab = await joinedTab(team, editor.cookie, workspaceId, "ben");
  ana.send({
    v: 1,
    type: "grant.set",
    pageId: roadmap,
    userId: editor.userId,
    role: "viewer",
  });
  assert.deepEqual((await tab.next("myAccess.changed")).pages, [
    { pageId: roadmap, role: "viewer" },
  ]);
  for (const pageId of [roadmap, plan]) {
    const version = await opened(tab, pageId);
    assert.equal(
      await refusal(tab, typeAt(pageId, version, "ben")),
      "forbidden",
    );
  }
  ana.send({
    v: 1,
    type: "grant.set",
    pageId: plan,
    userId: editor.userId,
    role: "editor",
  });
  await tab.next("myAccess.changed");
  const welcomeVersion = await opened(tab, welcome);
  await opened(ana, welcome);
  tab.send(typeAt(welcome, welcomeVersion, "ben"));
  assert.equal((await ana.next("page.steps")).pageId, welcome);
  await opened(ana, plan);
  tab.send(typeAt(plan, 0, "ben"));
  assert.equal((await ana.next("page.steps")).pageId, plan);
  assert.equal(
    await refusal(tab, {
      v: 1,
      type: "page.rename",
      path: "Roadmap/chart.svg",
      title: "Chart",
    }),
    "forbidden",
  );
  ana.send({
    v: 1,
    type: "grant.set",
    pageId: roadmap,
    userId: editor.userId,
    role: null,
  });
  assert.deepEqual((await tab.next("myAccess.changed")).pages, [
    { pageId: plan, role: "editor" },
  ]);
});

test("an owner adds someone on the server to a teamspace, and nobody else can", async () => {
  const { team, cookie, workspaceId, ana } = await workspaceWithOwner();
  const { cookie: benCookie } = await member(team, ana, "viewer", ben);
  const created = await team.call("/api/workspaces", { name: "Other" }, cookie);
  const other = String(created.body.workspaceId);
  const anaThere = await joinedTab(team, cookie, other, "ana-there");
  anaThere.send({ v: 1, type: "access.list" });
  const before = await anaThere.next("access.changed");
  assert.deepEqual(
    before.others.map(({ name, email }) => ({ name, email })),
    [ben],
  );
  const userId = before.others[0]?.userId ?? "";
  const listed = await openTab(team.url, benCookie);
  await listed.next("workspaces.listed");
  anaThere.send({ v: 1, type: "member.add", userId, role: "editor" });
  const after = await anaThere.next("access.changed");
  assert.deepEqual(after.others, []);
  assert.equal(
    after.members.find((item) => item.userId === userId)?.role,
    "editor",
  );
  const now = await listed.next("workspaces.listed");
  assert.equal(
    now.workspaces.some((item) => item.id === other),
    true,
  );

  const benTab = await joinedTab(team, benCookie, workspaceId, "ben");
  assert.equal(
    await refusal(benTab, { v: 1, type: "member.add", userId, role: "owner" }),
    "forbidden",
  );
  assert.equal(
    await refusal(anaThere, {
      v: 1,
      type: "member.add",
      userId: randomUUID(),
      role: "editor",
    }),
    "not-found",
  );
  const own = team.server.store.workspaces
    .all()
    .find(
      (item) =>
        item.private &&
        team.server.store.workspaces.role(item.id, userId) === null,
    );
  const anaPrivate = await joinedTab(
    team,
    cookie,
    own?.id ?? "",
    "ana-private",
  );
  anaPrivate.send({ v: 1, type: "access.list" });
  assert.deepEqual((await anaPrivate.next("access.changed")).others, []);
  assert.equal(
    await refusal(anaPrivate, {
      v: 1,
      type: "member.add",
      userId,
      role: "viewer",
    }),
    "forbidden",
  );
});
