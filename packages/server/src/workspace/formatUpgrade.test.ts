import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { prepareWorkspaceFolder } from "./workspaceFolder";

test("a workspace from before inline embeds shows its artifact links inline once", async () => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-format-"));
  try {
    await mkdir(join(folder, ".conotes"), { recursive: true });
    await mkdir(join(folder, "Notes"), { recursive: true });
    await writeFile(
      join(folder, ".conotes", "workspace.json"),
      JSON.stringify({
        id: "3b0c7c8e-3c55-4c3e-9d0c-6b2b1c8a9f10",
        name: "Old",
        formatVersion: 1,
      }),
    );
    await writeFile(join(folder, "Notes.md"), "[Chart](Notes/chart.html)\n");
    await writeFile(join(folder, "Notes", "Plain.md"), "Nothing to do.\n");
    const prepared = await prepareWorkspaceFolder(folder);
    assert.equal(prepared.formatVersion, 2);
    assert.equal(
      await readFile(join(folder, "Notes.md"), "utf8"),
      "![Chart](Notes/chart.html)\n",
    );
    assert.equal(
      await readFile(join(folder, "Notes", "Plain.md"), "utf8"),
      "Nothing to do.\n",
    );
    await writeFile(join(folder, "Notes.md"), "[Chart](Notes/chart.html)\n");
    await prepareWorkspaceFolder(folder);
    assert.equal(
      await readFile(join(folder, "Notes.md"), "utf8"),
      "[Chart](Notes/chart.html)\n",
    );
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
