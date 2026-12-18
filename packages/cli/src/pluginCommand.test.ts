import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pluginListSchema } from "@conotes/protocol";
import { sourceToolBridge } from "@conotes/runtime";
import { readOrCreateBrowserKey } from "./home/browserKey";
import { startLocalApp } from "./home/localApp";
import {
  createPluginStarter,
  packPluginFolder,
  startPluginDev,
} from "./pluginCommand";

const repoRoot = join(import.meta.dirname, "..", "..", "..");

test("plugin new creates a valid starter and refuses to overwrite", async () => {
  const folder = await mkdtemp(join(tmpdir(), "conotes-plugin-new-"));
  const target = join(folder, "My Helper");
  try {
    const manifest = await createPluginStarter(target);
    assert.equal(manifest.id, "my-helper");
    assert.equal(manifest.apiVersion, 1);
    const packed = await packPluginFolder(target);
    assert.equal(packed.manifest.id, "my-helper");
    await assert.rejects(createPluginStarter(target), /already exists/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("packPluginFolder packs the links and images examples and rejects symlinks", async () => {
  const links = await packPluginFolder(
    join(repoRoot, "examples", "plugins", "links"),
  );
  assert.equal(links.manifest.id, "links");
  const images = await packPluginFolder(
    join(repoRoot, "examples", "plugins", "images"),
  );
  assert.equal(images.manifest.id, "images");

  const folder = await mkdtemp(join(tmpdir(), "conotes-plugin-link-"));
  try {
    await createPluginStarter(folder);
    await writeFile(join(folder, ".DS_Store"), "finder");
    const packed = await packPluginFolder(folder);
    assert.deepEqual(
      packed.files.map((file) => file.path),
      ["main.js", "manifest.json", "styles.css"],
    );
    await symlink(join(folder, "main.js"), join(folder, "alias.js"));
    await assert.rejects(packPluginFolder(folder), /symbolic links/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test("plugin dev installs on the running local app, reloads on change, and keeps the last version after stop", async () => {
  const home = await mkdtemp(join(tmpdir(), "conotes-dev-home-"));
  const pluginDir = await mkdtemp(join(tmpdir(), "conotes-dev-plugin-"));
  const webAppFolder = await mkdtemp(join(tmpdir(), "conotes-dev-web-"));
  await writeFile(join(webAppFolder, "index.html"), "<!doctype html>");
  const app = await startLocalApp({
    home,
    here: home,
    port: 0,
    webAppFolder,
    toolBridge: sourceToolBridge(),
  });
  try {
    await createPluginStarter(pluginDir);
    const key = await readOrCreateBrowserKey(home);
    const fetchList = async () => {
      const response = await fetch(`${app.url}/api/plugins`, {
        headers: { "X-CoNotes-Key": key, Origin: app.url },
      });
      return pluginListSchema.parse(await response.json());
    };
    const logs: string[] = [];
    const dev = await startPluginDev(home, pluginDir, {
      log: (line) => logs.push(line),
    });
    assert.ok(logs.some((line) => line.includes("development copy")));
    const first = (await fetchList())[0];
    assert.ok(first);

    await writeFile(
      join(pluginDir, "main.js"),
      "export default function activate() { return () => {}; }\n",
    );
    let updated = first;
    for (let attempt = 0; attempt < 30; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const next = (await fetchList())[0];
      if (next !== undefined && next.root !== first.root) {
        updated = next;
        break;
      }
    }
    assert.notEqual(updated.root, first.root);
    await dev.close();

    const afterStop = (await fetchList())[0];
    assert.equal(afterStop?.root, updated.root);
    const script = await readFile(join(pluginDir, "main.js"), "utf8");
    assert.match(script, /activate/);
  } finally {
    await app.close();
    await rm(home, { recursive: true, force: true });
    await rm(pluginDir, { recursive: true, force: true });
    await rm(webAppFolder, { recursive: true, force: true });
  }
});
