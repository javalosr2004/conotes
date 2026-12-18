import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

const exec = promisify(execFile);
const cliFolder = join(import.meta.dirname, "..");
const repoRoot = join(cliFolder, "..", "..");

test("conotes/plugin types have no internal imports and compile standalone", async () => {
  const source = await readFile(join(cliFolder, "dist", "plugin.d.ts"), "utf8");
  assert.doesNotMatch(source, /\bimport\b/);
  assert.doesNotMatch(source, /@conotes\//);

  const folder = await mkdtemp(join(tmpdir(), "conotes-plugin-types-"));
  try {
    await mkdir(join(folder, "node_modules", "conotes", "dist"), {
      recursive: true,
    });
    await cp(
      join(cliFolder, "dist", "plugin.d.ts"),
      join(folder, "node_modules", "conotes", "dist", "plugin.d.ts"),
    );
    await writeFile(
      join(folder, "node_modules", "conotes", "package.json"),
      JSON.stringify({
        name: "conotes",
        type: "module",
        exports: {
          "./plugin": { types: "./dist/plugin.d.ts" },
        },
      }),
    );
    await writeFile(
      join(folder, "sample.ts"),
      `import type { App, Manifest } from "conotes/plugin";

export const manifest: Manifest = {
  id: "sample",
  name: "Sample",
  version: "1.0.0",
  apiVersion: 1,
};

export default function activate(app: App): () => void {
  const stop = app.commands.add({
    id: "ping",
    name: "Ping",
    async run() {
      const value = await app.storage.mine.get("count");
      await app.storage.shared.set("seen", value ?? 0);
      app.ui.notice({ title: app.workspace.name });
    },
  });
  app.ui.setSettings((element) => {
    element.textContent = "Settings";
  });
  return stop;
}
`,
    );
    const tsc = join(repoRoot, "node_modules", ".bin", "tsc");
    await exec(
      tsc,
      [
        "--noEmit",
        "--strict",
        "--module",
        "NodeNext",
        "--moduleResolution",
        "NodeNext",
        "--target",
        "ES2023",
        "--lib",
        "ES2023,DOM",
        join(folder, "sample.ts"),
      ],
      { cwd: folder },
    );
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
