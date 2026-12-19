import assert from "node:assert/strict";
import { test } from "node:test";
import { orderFileSchema } from "@conotes/protocol";
import type { Role } from "@conotes/protocol";
import { TestClient, pageIdAt } from "../testing/testClient";
import { makeWorkspace, readText } from "../testing/workspaceFolder";
import { WorkspaceHost } from "../workspace/workspaceHost";
import { todayIn } from "./templates";

const quick = { saveDelayMs: 20, snapshotDelayMs: 600_000 };
const templateId = "4a7a4c1e-2f6b-4d3a-9c1e-5b6d7e8f9a0b";
const first = "7d0c1f8e-3b2a-4c5d-8e9f-0a1b2c3d4e5f";
const second = "9e8d7c6b-5a4f-4e3d-9c2b-1a0f9e8d7c6b";
const meetingNotes = [
  "---",
  `id: ${templateId}`,
  "title: Weekly sync",
  "icon: 📝",
  "tags: [meeting]",
  "---",
  "# {{title}}",
  "",
  "Date: {{date}}",
  "",
  "- Attendees",
  "",
].join("\n");

test("today is the date in the person's time zone, else the server's", () => {
  const noon = new Date("2026-12-17T12:00:00Z");
  assert.equal(todayIn("Pacific/Kiritimati", noon), "2026-12-18");
  assert.equal(todayIn("America/Los_Angeles", noon), "2026-12-17");
  assert.equal(
    todayIn(null, noon),
    todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, noon),
  );
  assert.equal(
    todayIn("Mars/Olympus", noon),
    todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone, noon),
  );
});

test("a page from a template copies its body and frontmatter with a fresh id and filled placeholders", async () => {
  const folder = await makeWorkspace({
    "Templates/Meeting notes.md": meetingNotes,
    "Projects.md": "Projects\n",
  });
  const host = await WorkspaceHost.open(folder, quick);
  const ana = new TestClient(host, "ana");
  const fromTemplate = (pageId: string, parent: string | null) =>
    ana.request({
      v: 1,
      type: "page.fromTemplate",
      pageId,
      template: "Templates/Meeting notes.md",
      parent,
      timeZone: "Pacific/Kiritimati",
    });
  await fromTemplate(first, null);
  await fromTemplate(second, null);
  const today = todayIn("Pacific/Kiritimati");
  const body = `# Weekly sync\n\nDate: ${today}\n\n- Attendees\n`;
  assert.equal(
    await readText(folder, "Weekly sync.md"),
    `---\nid: ${first}\nicon: 📝\ntags: [meeting]\n---\n${body}`,
  );
  assert.equal(
    await readText(folder, "Weekly sync 2.md"),
    `---\nid: ${second}\ntitle: Weekly sync\nicon: 📝\ntags: [meeting]\n---\n${body}`,
  );
  assert.equal(
    await readText(folder, "Templates/Meeting notes.md"),
    meetingNotes,
  );
  assert.equal(pageIdAt(host, "Templates/Meeting notes.md"), templateId);
  const created = ana
    .last("tree.changed")
    ?.changes.find(
      (change) =>
        change.kind === "upserted" && change.entry.path === "Weekly sync 2.md",
    );
  assert.deepEqual(created?.kind === "upserted" && created.entry, {
    path: "Weekly sync 2.md",
    id: second,
    title: "Weekly sync",
    kind: "page",
    icon: "📝",
  });
  await host.close();
});

test("a page from a template can go inside another page", async () => {
  const folder = await makeWorkspace({
    "Templates/Spec.md": "## Goal\n\n## Plan\n",
    "Projects.md": "Projects\n",
  });
  const host = await WorkspaceHost.open(folder, quick);
  const ana = new TestClient(host, "ana");
  await ana.request({
    v: 1,
    type: "page.fromTemplate",
    pageId: first,
    template: "Templates/Spec.md",
    parent: "Projects.md",
    timeZone: null,
  });
  assert.equal(
    await readText(folder, "Projects/Spec.md"),
    `---\nid: ${first}\n---\n## Goal\n\n## Plan\n`,
  );
  await host.close();
});

test("only pages in the Templates folder are templates", async () => {
  const folder = await makeWorkspace({ "Plan.md": "Plan\n" });
  const host = await WorkspaceHost.open(folder, quick);
  const ana = new TestClient(host, "ana");
  await assert.rejects(
    ana.request({
      v: 1,
      type: "page.fromTemplate",
      pageId: first,
      template: "Plan.md",
      parent: null,
      timeZone: null,
    }),
    { code: "bad-message" },
  );
  await host.close();
});

test("creating from a template needs an editor who can read the template", async () => {
  const folder = await makeWorkspace({
    "Templates/Spec.md": "Spec\n",
    "Projects.md": "Projects\n",
  });
  const roles = new Map<string, Role>([["ana", "editor"]]);
  let projectsId = "";
  const host = await WorkspaceHost.open(folder, {
    ...quick,
    accessOf: (userId) =>
      userId === "gus"
        ? { role: null, pages: [{ pageId: projectsId, role: "editor" }] }
        : { role: roles.get(userId) ?? "viewer", pages: [] },
  });
  projectsId = pageIdAt(host, "Projects.md");
  const request = (client: TestClient, parent: string | null) =>
    client.request({
      v: 1,
      type: "page.fromTemplate",
      pageId: first,
      template: "Templates/Spec.md",
      parent,
      timeZone: null,
    });
  const vic = new TestClient(host, "vic-tab", "Vic", "vic");
  const gus = new TestClient(host, "gus-tab", "Gus", "gus");
  await Promise.all([vic.joined, gus.joined]);
  await assert.rejects(request(vic, null), { code: "forbidden" });
  await assert.rejects(request(gus, "Projects.md"), { code: "not-found" });
  await assert.rejects(
    vic.request({
      v: 1,
      type: "page.saveAsTemplate",
      pageId: first,
      path: "Projects.md",
    }),
    { code: "forbidden" },
  );
  const ana = new TestClient(host, "ana-tab", "Ana", "ana");
  await ana.joined;
  await request(ana, "Projects.md");
  assert.equal(pageIdAt(host, "Projects/Spec.md"), first);
  await host.close();
});

test("save as template copies the live page into a new Templates folder, placeholders kept", async () => {
  const folder = await makeWorkspace({
    "Plan.md": `---\nid: ${templateId}\nicon: 🗺️\n---\nDue {{date}}\n`,
  });
  const host = await WorkspaceHost.open(folder, {
    ...quick,
    saveDelayMs: 600_000,
  });
  const ana = new TestClient(host, "ana");
  await ana.open(templateId);
  ana.type(" soon");
  await ana.pushUntilConfirmed();
  const save = (pageId: string) =>
    ana.request({
      v: 1,
      type: "page.saveAsTemplate",
      pageId,
      path: "Plan.md",
    });
  await save(first);
  await save(second);
  assert.equal(
    await readText(folder, "Templates/Plan.md"),
    `---\nid: ${first}\nicon: 🗺️\n---\nDue {{date}} soon\n`,
  );
  assert.equal(
    await readText(folder, "Templates/Plan 2.md"),
    `---\nid: ${second}\nicon: 🗺️\ntitle: Plan\n---\nDue {{date}} soon\n`,
  );
  assert.equal(pageIdAt(host, "Templates/Plan.md"), first);
  assert.equal(host.entries()[0]?.entry.path, "Plan.md");
  assert.ok(host.entries().some((item) => item.entry.path === "Templates"));
  await host.close();
});

test("a template is copied with the pages and files inside it, their order and links", async () => {
  const folder = await makeWorkspace({
    "Templates/Project.md":
      "See [brief](Project/Brief.md), [home](../Home.md) and ![map](Project/map.svg)\n",
    "Templates/Project/Brief.md": `---\nid: ${templateId}\n---\nBack to [project](../Project.md)\n`,
    "Templates/Project/Assets/Logo.md": "Logo\n",
    "Templates/Project/map.svg": "<svg/>",
    "Home.md": "Home\n",
    "Work.md": "Work\n",
    ".conotes/order.json": JSON.stringify({
      "Templates/Project": ["Brief.md", "Assets"],
    }),
  });
  const host = await WorkspaceHost.open(folder, quick);
  const ana = new TestClient(host, "ana");
  await ana.request({
    v: 1,
    type: "page.fromTemplate",
    pageId: first,
    template: "Templates/Project.md",
    title: "Apollo",
    parent: "Work.md",
    timeZone: null,
  });
  assert.equal(
    await readText(folder, "Work/Apollo.md"),
    `---\nid: ${first}\n---\nSee [brief](Apollo/Brief.md), [home](../Home.md) and ![map](Apollo/map.svg)\n`,
  );
  const brief = await readText(folder, "Work/Apollo/Brief.md");
  assert.match(brief, /Back to \[project\]\(\.\.\/Apollo\.md\)/);
  assert.doesNotMatch(brief, new RegExp(templateId));
  assert.equal(await readText(folder, "Work/Apollo/map.svg"), "<svg/>");
  assert.match(await readText(folder, "Work/Apollo/Assets/Logo.md"), /Logo/);
  assert.equal(pageIdAt(host, "Templates/Project/Brief.md"), templateId);
  const order = orderFileSchema.parse(
    JSON.parse(await readText(folder, ".conotes/order.json")),
  );
  assert.deepEqual(order["Work/Apollo"], ["Brief.md", "Assets"]);
  await host.close();
});
