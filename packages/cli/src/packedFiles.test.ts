import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";

const packageFolder = join(import.meta.dirname, "..");
function pathsIn(value: unknown): string[] {
  if (typeof value !== "object" || value === null) return [];
  if ("path" in value && typeof value.path === "string") return [value.path];
  return Object.values(value).flatMap(pathsIn);
}

test("the npm package builds before packing and holds only the bundle, the web app, its licenses and package.json", async () => {
  const manifest = await readFile(join(packageFolder, "package.json"), "utf8");
  assert.match(manifest, /"prepack": "[^"]*\bbuild\b/);
  const folder = await mkdtemp(join(tmpdir(), "conotes-pack-"));
  try {
    for (const name of ["package.json", "LICENSE"]) {
      await cp(join(packageFolder, name), join(folder, name));
    }
    for (const path of [
      "dist/conotes.mjs",
      "dist/app.mjs",
      "dist/plugin.d.ts",
      "dist/THIRD_PARTY_LICENSES",
      "dist/web/index.html",
      "dist/web/assets/app.js",
      "src/bin.ts",
      "tsconfig.json",
    ]) {
      await mkdir(join(folder, path, ".."), { recursive: true });
      await writeFile(join(folder, path), "x");
    }
    const npm = await mkdtemp(join(tmpdir(), "conotes-npm-"));
    const { stdout } = await promisify(execFile)(
      "npm",
      ["pack", "--dry-run", "--json", "--ignore-scripts"],
      {
        cwd: folder,
        env: {
          ...process.env,
          npm_config_cache: join(npm, "cache"),
          npm_config_logs_dir: join(npm, "logs"),
        },
      },
    ).finally(() => rm(npm, { recursive: true, force: true }));
    const files = pathsIn(JSON.parse(stdout)).sort();
    assert.deepEqual(files, [
      "LICENSE",
      "dist/THIRD_PARTY_LICENSES",
      "dist/app.mjs",
      "dist/conotes.mjs",
      "dist/plugin.d.ts",
      "dist/web/assets/app.js",
      "dist/web/index.html",
      "package.json",
    ]);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
