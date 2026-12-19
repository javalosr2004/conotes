import assert from "node:assert/strict";
import { cp, mkdir, readdir, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { TestClient, pageIdAt } from "../testing/testClient";
import {
  eventually,
  makeWorkspace,
  readText,
} from "../testing/workspaceFolder";
import { reportFile } from "../testing/fakeRuntime";
import { WorkspaceHost } from "../workspace/workspaceHost";

const quick = { saveDelayMs: 20, snapshotDelayMs: 600_000 };
const uuid = "4a7a4c1e-2f6b-4d3a-9c1e-5b6d7e8f9a0b";

async function filesIn(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true });
  return entries.filter((entry) => !entry.startsWith(".conotes")).sort();
}

test("opening a workspace and reading pages writes no page file", async () => {
  const welcome = "# Welcome\n\nHello *there*\n";
  const folder = await makeWorkspace({
    "Welcome.md": welcome,
    "Research/Sources.md": "- one\n",
  });
  const before = await stat(join(folder, "Welcome.md"));
  const host = await WorkspaceHost.open(folder, quick);
  const ana = new TestClient(host, "ana");
  await ana.open(pageIdAt(host, "Welcome.md"));
  await ana.open(pageIdAt(host, "Research"));
  await ana.request({ v: 1, type: "search.query", query: "hello" });
  await host.close();
  assert.equal(await readText(folder, "Welcome.md"), welcome);
  assert.equal(
    (await stat(join(folder, "Welcome.md"))).mtimeMs,
    before.mtimeMs,
  );
  assert.deepEqual(await filesIn(folder), [
    "Research",
    "Research/Sources.md",
    "Welcome.md",
  ]);
  const again = await WorkspaceHost.open(folder, quick);
  assert.equal(pageIdAt(again, "Welcome.md"), pageIdAt(host, "Welcome.md"));
  await again.close();
});

test("the tree lists pages, directory pages, artifacts and files in order", async () => {
  const folder = await makeWorkspace({
    "Welcome.md": "---\nicon: hi\n---\nHi\n",
    "Roadmap.md": '---\ntitle: "Road/map"\nicon: 🗺️\n---\nPlan\n',
    "Roadmap/Q1 plan.md": "Q1\n",
    "Roadmap/diagram.png": "png",
    "Research/Sources.md": "S\n",
    "report.html": "<p>hi</p>",
    "node_modules/x/index.js": "x",
    ".gitignore": "node_modules\n",
    ".conotes/order.json": JSON.stringify({ "": ["Welcome.md", "Roadmap.md"] }),
  });
  const host = await WorkspaceHost.open(folder, quick);
  const ana = new TestClient(host, "ana");
  const joined = ana.last("workspace.joined");
  assert.deepEqual(
    joined?.tree.map(({ path, title, kind, icon }) => ({
      path,
      title,
      kind,
      icon,
    })),
    [
      { path: "Welcome.md", title: "Welcome", kind: "page", icon: undefined },
      { path: "Roadmap.md", title: "Road/map", kind: "page", icon: "🗺️" },
      {
        path: "Roadmap/diagram.png",
        title: "diagram.png",
        kind: "file",
        icon: undefined,
      },
      {
        path: "Roadmap/Q1 plan.md",
        title: "Q1 plan",
        kind: "page",
        icon: undefined,
      },
      {
        path: "report.html",
        title: "report.html",
        kind: "artifact",
        icon: undefined,
      },
      { path: "Research", title: "Research", kind: "page", icon: undefined },
      {
        path: "Research/Sources.md",
        title: "Sources",
        kind: "page",
        icon: undefined,
      },
    ].map((entry) =>
      entry.icon === undefined ? { ...entry, icon: undefined } : entry,
    ),
  );
  await host.close();
});

test("a page icon is written to its frontmatter and read back from hand edits", async () => {
  const folder = await makeWorkspace({
    "Plan.md": "---\ntags: [a, b] # mine\n---\nPlan\n",
  });
  const host = await WorkspaceHost.open(folder, quick);
  const id = pageIdAt(host, "Plan.md");
  const ana = new TestClient(host, "ana");
  const iconInTree = (): string | undefined =>
    ana
      .last("tree.changed")
      ?.changes.flatMap((change) =>
        change.kind === "upserted" && change.entry.path === "Plan.md"
          ? [change.entry.icon ?? "none"]
          : [],
      )[0];
  await ana.request({
    v: 1,
    type: "page.setIcon",
    path: "Plan.md",
    icon: "🚀",
  });
  assert.equal(
    await readText(folder, "Plan.md"),
    `---\ntags: [a, b] # mine\nid: ${id}\nicon: 🚀\n---\nPlan\n`,
  );
  assert.equal(iconInTree(), "🚀");
  const handEdited = `---\ntags: [a, b] # mine\nid: ${id}\nicon: 🌱\n---\nPlan\n`;
  await writeFile(join(folder, "Plan.md"), handEdited);
  await reportFile(host, {
    v: 1,
    type: "file.changed",
    path: "Plan.md",
    baseVersion: null,
    content: handEdited,
  });
  await eventually(() => iconInTree() === "🌱");
  await ana.request({
    v: 1,
    type: "page.setIcon",
    path: "Plan.md",
    icon: null,
  });
  assert.equal(
    await readText(folder, "Plan.md"),
    `---\ntags: [a, b] # mine\nid: ${id}\n---\nPlan\n`,
  );
  assert.equal(iconInTree(), "none");
  await host.close();
});

test("a copied page with a duplicate id gets its own id", async () => {
  const folder = await makeWorkspace({
    "Plan.md": `---\nid: ${uuid}\n---\nPlan\n`,
  });
  const host = await WorkspaceHost.open(folder, quick);
  await cp(join(folder, "Plan.md"), join(folder, "Plan copy.md"));
  await reportFile(host, {
    v: 1,
    type: "file.changed",
    path: "Plan copy.md",
    baseVersion: null,
    content: `---\nid: ${uuid}\n---\nPlan\n`,
  });
  assert.equal(pageIdAt(host, "Plan.md"), uuid);
  const copyId = pageIdAt(host, "Plan copy.md");
  assert.notEqual(copyId, uuid);
  assert.equal(
    await readText(folder, "Plan copy.md"),
    `---\nid: ${copyId}\n---\nPlan\n`,
  );
  const ana = new TestClient(host, "ana");
  await ana.open(copyId);
  ana.type(" B");
  await ana.pushUntilConfirmed();
  await host.close();
  assert.equal(
    await readText(folder, "Plan copy.md"),
    `---\nid: ${copyId}\n---\nPlan B\n`,
  );
  assert.equal(
    await readText(folder, "Plan.md"),
    `---\nid: ${uuid}\n---\nPlan\n`,
  );
});

test("a copy keeps its own id when the page it was copied from goes", async () => {
  const folder = await makeWorkspace({
    "Plan.md": `---\nid: ${uuid}\n---\nPlan\n`,
  });
  const host = await WorkspaceHost.open(folder, quick);
  await cp(join(folder, "Plan.md"), join(folder, "Plan copy.md"));
  await reportFile(host, {
    v: 1,
    type: "file.changed",
    path: "Plan copy.md",
    baseVersion: null,
    content: `---\nid: ${uuid}\n---\nPlan\n`,
  });
  const copyId = pageIdAt(host, "Plan copy.md");
  const ana = new TestClient(host, "ana");
  await ana.request({ v: 1, type: "page.trash", path: "Plan.md" });
  assert.equal(pageIdAt(host, "Plan copy.md"), copyId);
  await host.close();
  const again = await WorkspaceHost.open(folder, quick);
  assert.equal(pageIdAt(again, "Plan copy.md"), copyId);
  await again.close();
});

test("a directory page gets its file when written in or linked to", async () => {
  const folder = await makeWorkspace({
    "Research/Sources.md": "S\n",
    "Ideas/Later.md": "L\n",
    "Home.md": "Home\n",
  });
  const host = await WorkspaceHost.open(folder, quick);
  const research = pageIdAt(host, "Research");
  const ideas = pageIdAt(host, "Ideas");
  const ana = new TestClient(host, "ana");
  await ana.open(research);
  assert.equal(ana.text(), "");
  ana.type("Notes");
  await ana.pushUntilConfirmed();
  await eventually(() =>
    host.entries().some((item) => item.entry.path === "Research.md"),
  );
  assert.equal(pageIdAt(host, "Research.md"), research);
  assert.equal(
    await readText(folder, "Research.md"),
    `---\nid: ${research}\n---\nNotes\n`,
  );
  const home = pageIdAt(host, "Home.md");
  await ana.open(home);
  const state = ana.editor();
  const link = state.schema.mark("link", { href: "Ideas.md" });
  ana.state = state.apply(
    state.tr.insert(
      state.doc.content.size - 1,
      state.schema.text(" ideas", [link]),
    ),
  );
  await ana.pushUntilConfirmed();
  await eventually(() =>
    host.entries().some((item) => item.entry.path === "Ideas.md"),
  );
  assert.equal(await readText(folder, "Ideas.md"), `---\nid: ${ideas}\n---\n`);
  await host.close();
});

test("renaming a page renames its file and folder and rewrites links", async () => {
  const folder = await makeWorkspace({
    "Roadmap.md": "Plan, see [Q1](Roadmap/Q1%20plan.md)\n",
    "Roadmap/Q1 plan.md": "Back to [the roadmap](../Roadmap.md)\n",
    "Home.md":
      "Read [Roadmap](Roadmap.md) and [Q1](Roadmap/Q1%20plan.md#goals).\n\n[Roadmap](Roadmap.md)\n",
    "Other.md": "Nothing here\n",
  });
  const host = await WorkspaceHost.open(folder, quick);
  const roadmap = pageIdAt(host, "Roadmap.md");
  const home = pageIdAt(host, "Home.md");
  const ana = new TestClient(host, "ana");
  await ana.request({
    v: 1,
    type: "page.rename",
    path: "Roadmap.md",
    title: "Plan: 2027",
  });
  assert.equal(pageIdAt(host, "Plan- 2027.md"), roadmap);
  assert.equal(
    await readText(folder, "Plan- 2027.md"),
    `---\nid: ${roadmap}\ntitle: "Plan: 2027"\n---\nPlan, see [Q1](Plan-%202027/Q1%20plan.md)\n`,
  );
  assert.equal(
    await readText(folder, "Home.md"),
    `---\nid: ${home}\n---\n` +
      "Read [Roadmap](Plan-%202027.md) and [Q1](Plan-%202027/Q1%20plan.md#goals).\n\n[Plan: 2027](Plan-%202027.md)\n",
  );
  assert.match(
    await readText(folder, "Plan- 2027/Q1 plan.md"),
    /\[the roadmap\]\(\.\.\/Plan-%202027\.md\)\n$/,
  );
  assert.equal(await readText(folder, "Other.md"), "Nothing here\n");
  const changed = ana.last("tree.changed");
  assert.ok(
    changed?.changes.some(
      (change) => change.kind === "removed" && change.path === "Roadmap.md",
    ),
  );
  await host.close();
});

test("moving a page rewrites its own links and keeps its place", async () => {
  const folder = await makeWorkspace({
    "A.md": "Go to [B](B.md)\n",
    "B.md": "Go to [A](A.md)\n",
    "Archive.md": "Old things\n",
  });
  const host = await WorkspaceHost.open(folder, quick);
  const a = pageIdAt(host, "A.md");
  const b = pageIdAt(host, "B.md");
  const ana = new TestClient(host, "ana");
  await ana.request({
    v: 1,
    type: "page.move",
    path: "A.md",
    parent: "Archive.md",
    index: 0,
  });
  assert.equal(pageIdAt(host, "Archive/A.md"), a);
  assert.equal(
    await readText(folder, "Archive/A.md"),
    `---\nid: ${a}\n---\nGo to [B](../B.md)\n`,
  );
  assert.equal(
    await readText(folder, "B.md"),
    `---\nid: ${b}\n---\nGo to [A](Archive/A.md)\n`,
  );
  await ana.request({
    v: 1,
    type: "page.move",
    path: "B.md",
    parent: null,
    index: 0,
  });
  const ben = new TestClient(host, "ben");
  assert.deepEqual(
    ben.last("workspace.joined")?.tree.map((entry) => entry.path),
    ["B.md", "Archive.md", "Archive/A.md"],
  );
  await host.close();
});

test("trash and restore bring a page and its children back", async () => {
  const folder = await makeWorkspace({
    "Roadmap.md": "Plan\n",
    "Roadmap/Q1 plan.md": "Q1\n",
    "Home.md": "Home\n",
  });
  const host = await WorkspaceHost.open(folder, quick);
  const roadmap = pageIdAt(host, "Roadmap.md");
  const ana = new TestClient(host, "ana");
  await ana.open(roadmap);
  ana.type(" B");
  await ana.pushUntilConfirmed();
  await ana.request({ v: 1, type: "page.trash", path: "Roadmap.md" });
  assert.deepEqual(await filesIn(folder), ["Home.md"]);
  await ana.request({ v: 1, type: "trash.list" });
  const [listed, ...others] = ana.last("trash.listed")?.items ?? [];
  assert.equal(others.length, 0);
  assert.equal(listed?.path, "Roadmap.md");
  await ana.request({
    v: 1,
    type: "trash.restore",
    trashId: listed.id,
  });
  assert.deepEqual(await filesIn(folder), [
    "Home.md",
    "Roadmap",
    "Roadmap.md",
    "Roadmap/Q1 plan.md",
  ]);
  assert.match(await readText(folder, "Roadmap.md"), /Plan B\n$/);
  assert.equal(pageIdAt(host, "Roadmap.md"), roadmap);
  await host.close();
});

test("creating a page writes it with the client's id at the end", async () => {
  const folder = await makeWorkspace({ "Home.md": "Home\n", "Zoo.md": "Z\n" });
  const host = await WorkspaceHost.open(folder, quick);
  const ana = new TestClient(host, "ana");
  await ana.request({
    v: 1,
    type: "page.create",
    pageId: uuid,
    parent: null,
    title: "Home",
  });
  assert.equal(
    await readText(folder, "Home 2.md"),
    `---\nid: ${uuid}\ntitle: Home\n---\n`,
  );
  const ordered = ana
    .last("tree.changed")
    ?.changes.find((change) => change.kind === "ordered");
  assert.deepEqual(ordered, {
    kind: "ordered",
    folder: "",
    names: ["Home.md", "Zoo.md", "Home 2.md"],
  });
  await ana.open(uuid);
  assert.equal(ana.text(), "");
  await host.close();
});

test("an agent moving a page keeps its id and its live edits", async () => {
  const folder = await makeWorkspace({
    "Plan.md": `---\nid: ${uuid}\n---\nPlan\n`,
  });
  const host = await WorkspaceHost.open(folder, quick);
  const ana = new TestClient(host, "ana");
  await ana.open(uuid);
  ana.type(" B");
  await ana.pushUntilConfirmed();
  await host.idle();
  await mkdir(join(folder, "Archive"));
  await rename(join(folder, "Plan.md"), join(folder, "Archive", "Plan.md"));
  await reportFile(host, {
    v: 1,
    type: "file.moved",
    from: "Plan.md",
    to: "Archive/Plan.md",
  });
  assert.equal(pageIdAt(host, "Archive/Plan.md"), uuid);
  ana.type(" C");
  await ana.pushUntilConfirmed();
  await host.close();
  assert.equal(
    await readText(folder, "Archive/Plan.md"),
    `---\nid: ${uuid}\n---\nPlan B C\n`,
  );
  assert.deepEqual(await filesIn(folder), ["Archive", "Archive/Plan.md"]);
});

test("renaming a file keeps its place and its links", async () => {
  const folder = await makeWorkspace({
    "Home.md": "![chart](chart.svg)\n",
    "chart.svg": "<svg/>",
    "z.txt": "z",
    ".conotes/order.json": JSON.stringify({
      "": ["z.txt", "chart.svg", "Home.md"],
    }),
  });
  const host = await WorkspaceHost.open(folder, quick);
  const home = pageIdAt(host, "Home.md");
  const ana = new TestClient(host, "ana");
  await ana.request({
    v: 1,
    type: "page.rename",
    path: "chart.svg",
    title: "sales.svg",
  });
  assert.deepEqual(await filesIn(folder), ["Home.md", "sales.svg", "z.txt"]);
  assert.equal(
    await readText(folder, "Home.md"),
    `---\nid: ${home}\n---\n![chart](sales.svg)\n`,
  );
  assert.deepEqual(
    host.entries().map((item) => item.entry.path),
    ["z.txt", "sales.svg", "Home.md"],
  );
  await host.close();
});

test("names that differ only by case or accent form get their own file", async () => {
  const folder = await makeWorkspace({ "notes.md": "n\n" });
  const host = await WorkspaceHost.open(folder, quick);
  const ana = new TestClient(host, "ana");
  const titles = ["Notes", "Café", "Café", "CAFÉ"];
  const ids = [
    "4a7a4c1e-2f6b-4d3a-9c1e-5b6d7e8f9a01",
    "4a7a4c1e-2f6b-4d3a-9c1e-5b6d7e8f9a02",
    "4a7a4c1e-2f6b-4d3a-9c1e-5b6d7e8f9a03",
    "4a7a4c1e-2f6b-4d3a-9c1e-5b6d7e8f9a04",
  ];
  for (const [index, title] of titles.entries()) {
    await ana.request({
      v: 1,
      type: "page.create",
      pageId: ids[index] ?? uuid,
      parent: null,
      title,
    });
  }
  const names = (await filesIn(folder)).map((name) => name.normalize("NFC"));
  assert.deepEqual(names, [
    "CAF\u00c9 3.md",
    "Caf\u00e9 2.md",
    "Caf\u00e9.md",
    "Notes 2.md",
    "notes.md",
  ]);
  await ana.request({
    v: 1,
    type: "page.rename",
    path: "Notes 2.md",
    title: "NOTES",
  });
  assert.ok((await filesIn(folder)).includes("Notes 2.md"));
  assert.equal(
    host.entries().find((item) => item.entry.path === "Notes 2.md")?.entry
      .title,
    "NOTES",
  );
  await host.close();
});

test("a rename that only changes capital letters keeps the file's name", async () => {
  const folder = await makeWorkspace({
    "Daily Plans.md": "- [Today](Daily%20Plans/Today.md)\n",
    "Daily Plans/Today.md": "Plan\n",
    "Home.md": "[Daily Plans](Daily%20Plans.md)\n",
    "photo.PNG": "png",
  });
  const host = await WorkspaceHost.open(folder, quick);
  const daily = pageIdAt(host, "Daily Plans.md");
  const ana = new TestClient(host, "ana");
  await ana.request({
    v: 1,
    type: "page.rename",
    path: "Daily Plans.md",
    title: "Daily plans",
  });
  assert.deepEqual(await filesIn(folder), [
    "Daily Plans",
    "Daily Plans.md",
    "Daily Plans/Today.md",
    "Home.md",
    "photo.PNG",
  ]);
  assert.equal(
    await readText(folder, "Daily Plans.md"),
    `---\nid: ${daily}\ntitle: Daily plans\n---\n- [Today](Daily%20Plans/Today.md)\n`,
  );
  assert.match(
    await readText(folder, "Home.md"),
    /\[Daily plans\]\(Daily%20Plans\.md\)\n$/,
  );
  assert.equal(pageIdAt(host, "Daily Plans.md"), daily);
  await assert.rejects(
    ana.request({
      v: 1,
      type: "page.rename",
      path: "photo.PNG",
      title: "photo.png",
    }),
    /only in capital letters/,
  );
  await host.close();
});

test("a page whose extension is upper case saves to its own file", async () => {
  const folder = await makeWorkspace({
    "Upper.MD": "Upper\n",
    "Mixed.Md": "Mixed\n",
    "Mixed/Child.md": "Child\n",
  });
  const host = await WorkspaceHost.open(folder, quick);
  assert.deepEqual(
    host.entries().map((item) => item.entry.path),
    ["Mixed.Md", "Mixed/Child.md", "Upper.MD"],
  );
  for (const path of ["Upper.MD", "Mixed.Md"]) {
    const ana = new TestClient(host, path);
    await ana.open(pageIdAt(host, path));
    ana.type(" edited");
    await ana.pushUntilConfirmed();
  }
  await host.close();
  assert.deepEqual(await filesIn(folder), [
    "Mixed",
    "Mixed.Md",
    "Mixed/Child.md",
    "Upper.MD",
  ]);
  assert.match(await readText(folder, "Upper.MD"), /Upper edited/);
  assert.match(await readText(folder, "Mixed.Md"), /Mixed edited/);
});

test("a file name the protocol cannot carry is left out, and joining works", async () => {
  const folder = await makeWorkspace({
    "back\\slash.md": "odd\n",
    "Fine.md": "fine\n",
  });
  const host = await WorkspaceHost.open(folder, quick);
  const ana = new TestClient(host, "ana");
  assert.deepEqual(
    ana.last("workspace.joined")?.tree.map((entry) => entry.path),
    ["Fine.md"],
  );
  await host.close();
});

test("agent instructions come first under their own title and keep their name", async () => {
  const folder = await makeWorkspace({
    "Welcome.md": "Hi\n",
    "CONOTES.md": "---\ntitle: Other\n---\nUse US spelling.\n",
    "Research.md": "R\n",
    ".conotes/order.json": JSON.stringify({
      "": ["Welcome.md", "CONOTES.md", "Research.md"],
    }),
  });
  const host = await WorkspaceHost.open(folder, quick);
  const ana = new TestClient(host, "ana");
  assert.deepEqual(
    ana.last("workspace.joined")?.tree.map(({ title }) => title),
    ["Agent instructions", "Welcome", "Research"],
  );
  await assert.rejects(
    ana.request({
      v: 1,
      type: "page.rename",
      path: "CONOTES.md",
      title: "Rules",
    }),
    /keep their name/,
  );
  await ana.request({
    v: 1,
    type: "page.move",
    path: "CONOTES.md",
    parent: "Research.md",
    index: 0,
  });
  const moved = await readText(folder, "Research/CONOTES.md");
  assert.match(moved, /Use US spelling\./);
  assert.doesNotMatch(moved, /^title:/m);
  const ben = new TestClient(host, "ben");
  assert.deepEqual(
    ben.last("workspace.joined")?.tree.map(({ title }) => title),
    ["Welcome", "Research", "Agent instructions"],
  );
  await ana.request({
    v: 1,
    type: "page.create",
    pageId: uuid,
    parent: null,
    title: "CONOTES",
  });
  assert.equal(pageIdAt(host, "CONOTES.md"), uuid);
  await host.close();
});
