import assert from "node:assert/strict";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { temporaryFolder } from "../testing/runtimeHarness";
import { watchFolder } from "../watch/watchFolder";
import { addFile } from "./addFile";
import type { AddFileRules } from "./addFile";

async function setup(rules: Partial<AddFileRules> = {}) {
  const workspace = await temporaryFolder("conotes-add-");
  const outside = await temporaryFolder("conotes-outside-");
  await mkdir(join(workspace, "Trips"));
  await writeFile(join(workspace, "Trips/Lisbon.md"), "Lisbon\n");
  await writeFile(join(outside, "ticket (1).pdf"), "%PDF");
  const asked: string[] = [];
  const add = (from: string, page = "Trips/Lisbon.md", name?: string) =>
    addFile(
      {
        roots: { workspace, places: [], conotes: join(outside, ".conotes") },
        confined: false,
        mayReadAnywhere: () => false,
        ask: (title) => {
          asked.push(title);
          return Promise.resolve({ outcome: "selected", optionId: "allow" });
        },
        write: async (path, bytes) => {
          await mkdir(join(workspace, path, ".."), { recursive: true });
          await writeFile(join(workspace, path), bytes);
          return path;
        },
        ...rules,
      },
      { from, page, name },
    );
  return { workspace, outside, asked, add };
}

test("a file from elsewhere is copied beside the page after the person allows it", async () => {
  const { workspace, outside, asked, add } = await setup();
  const from = join(outside, "ticket (1).pdf");
  assert.match(
    await add(from),
    /\[ticket \(1\)\.pdf\]\(Lisbon\/ticket%20%281%29\.pdf\)/,
  );
  assert.match(await add(from), /Added Trips\/Lisbon\/ticket \(1\) 2\.pdf/);
  assert.equal(asked.length, 2);
  assert.match(asked[0] ?? "", /^Copy .*ticket \(1\)\.pdf into the workspace$/);
  assert.equal(
    await readFile(join(workspace, "Trips/Lisbon/ticket (1).pdf"), "utf8"),
    "%PDF",
  );
});

test("no question for a workspace file or when everything is allowed, and a refusal copies nothing", async () => {
  const { workspace, outside, asked, add } = await setup();
  await writeFile(join(workspace, "chart.png"), "png");
  await add(join(workspace, "chart.png"));
  assert.deepEqual(asked, []);
  const open = await setup({ mayReadAnywhere: () => true });
  await open.add(join(open.outside, "ticket (1).pdf"));
  assert.deepEqual(open.asked, []);
  const refusing = await setup({
    ask: () => Promise.resolve({ outcome: "selected", optionId: "reject" }),
  });
  await assert.rejects(
    refusing.add(join(refusing.outside, "ticket (1).pdf")),
    /did not allow/,
  );
  const shared = await setup({ confined: true });
  await assert.rejects(
    shared.add(join(shared.outside, "ticket (1).pdf")),
    /shared computer/,
  );
  await symlink(join(outside, "ticket (1).pdf"), join(workspace, "link.pdf"));
  await add(join(workspace, "link.pdf"));
  assert.equal(asked.length, 1, "a link out of the workspace asks too");
});

test("pages, agent settings, missing files and missing pages are refused", async () => {
  const { workspace, outside, add } = await setup();
  const from = join(outside, "ticket (1).pdf");
  await assert.rejects(add(from, "Trips/Lisbon.md", "Note.md"), /are pages/);
  await assert.rejects(
    add(from, "Trips/Lisbon.md", "opencode.json"),
    /does not add/,
  );
  await assert.rejects(add(from, "Trips/Porto.md"), /no page at/);
  await assert.rejects(add(join(workspace, "none.pdf")), /no file at/);
  await assert.rejects(add(outside), /no file at/);
});

test("the link uses the name the server chose", async () => {
  const { workspace, add } = await setup({
    write: () => Promise.resolve("Trips/Lisbon/map (conflict).png"),
  });
  await writeFile(join(workspace, "map.png"), "png");
  assert.match(
    await add(join(workspace, "map.png")),
    /\(Lisbon\/map%20%28conflict%29\.png\)/,
  );
});

test("two files added at once with one name are both kept", async () => {
  const workspace = await temporaryFolder("conotes-add-");
  const watcher = await watchFolder(workspace, () => undefined);
  const paths = await Promise.all(
    ["one", "two"].map((text) =>
      watcher.addFile("Trip/map.png", Buffer.from(text)),
    ),
  );
  watcher.close();
  assert.deepEqual(paths, ["Trip/map.png", "Trip/map 2.png"]);
  assert.deepEqual(
    await Promise.all(
      paths.map((path) => readFile(join(workspace, path), "utf8")),
    ),
    ["one", "two"],
  );
});
