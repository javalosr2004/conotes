import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { sha256Of } from "../mirror/mirrorIndex";
import { pageIdAt } from "../testing/testClient";
import { makeWorkspace } from "../testing/workspaceFolder";
import { statePath } from "./workspaceFolder";
import { WorkspaceHost } from "./workspaceHost";

const quick = { saveDelayMs: 20, snapshotDelayMs: 600_000 };

async function oldWorkspace(): Promise<string> {
  const folder = await makeWorkspace({
    "Notes.md":
      "Rain  *this*   month.\n\n[Chart](Notes/chart.html)\n\n[Map](map.svg)\n\n![Beds](beds.svg)\n",
    "Plain.md": "Nothing to do.\n",
  });
  await mkdir(statePath(folder), { recursive: true });
  await writeFile(
    statePath(folder, "workspace.json"),
    JSON.stringify({
      id: "3b0c7c8e-3c55-4c3e-9d0c-6b2b1c8a9f10",
      name: "Old",
      formatVersion: 1,
    }),
  );
  return folder;
}

test("opening a workspace from before inline embeds shows its artifact links inline once, as a server save", async () => {
  const folder = await oldWorkspace();
  const host = await WorkspaceHost.open(folder, quick);
  const notesId = pageIdAt(host, "Notes.md");
  await host.close();

  const notes = await readFile(join(folder, "Notes.md"), "utf8");
  assert.match(
    notes,
    /\nRain {2}\*this\* {3}month\.\n\n!\[Chart\]\(Notes\/chart\.html\)\n\n!\[Map\]\(map\.svg\)\n\n!\[Beds\]\(beds\.svg\)\n$/,
  );
  assert.equal(
    await readFile(join(folder, "Plain.md"), "utf8"),
    "Nothing to do.\n",
  );
  const written = await readFile(statePath(folder, "written.json"), "utf8");
  assert.match(
    written,
    new RegExp(`"${notesId}": \\{\\s*"hash": "${sha256Of(notes)}"`),
  );
  assert.deepEqual(
    JSON.parse(await readFile(statePath(folder, "workspace.json"), "utf8")),
    {
      id: "3b0c7c8e-3c55-4c3e-9d0c-6b2b1c8a9f10",
      name: "Old",
      formatVersion: 2,
    },
  );

  await writeFile(join(folder, "Plain.md"), "[Chart](Notes/chart.html)\n");
  const reopened = await WorkspaceHost.open(folder, quick);
  await reopened.close();
  assert.equal(
    await readFile(join(folder, "Plain.md"), "utf8"),
    "[Chart](Notes/chart.html)\n",
  );
});

const untouched: Record<string, { before: string; after: string }> = {
  "Windows.md": {
    before: "Intro\r\nline two\r\n\r\n[Chart](c.html)\r\n\r\n* a\r\n* b\r\n",
    after: "Intro\r\nline two\r\n\r\n![Chart](c.html)\r\n\r\n* a\r\n* b\r\n",
  },
  "Listed.md": {
    before: "+ one\n+ [Chart](c.html)\n\n> [Map](m.svg)\n",
    after: "+ one\n+ ![Chart](c.html)\n\n> ![Map](m.svg)\n",
  },
};

for (const [name, { before, after }] of Object.entries(untouched)) {
  test(`the upgrade of ${name} changes only its artifact links and keeps its line endings`, async () => {
    const folder = await makeWorkspace({ [name]: before });
    await mkdir(statePath(folder), { recursive: true });
    await writeFile(
      statePath(folder, "workspace.json"),
      JSON.stringify({
        id: "3b0c7c8e-3c55-4c3e-9d0c-6b2b1c8a9f10",
        name: "Old",
        formatVersion: 1,
      }),
    );
    const host = await WorkspaceHost.open(folder, quick);
    const pageId = pageIdAt(host, name);
    await host.close();
    const newline = before.includes("\r\n") ? "\r\n" : "\n";
    assert.equal(
      JSON.stringify(await readFile(join(folder, name), "utf8")),
      JSON.stringify(
        `---${newline}id: ${pageId}${newline}---${newline}${after}`,
      ),
    );
  });
}
