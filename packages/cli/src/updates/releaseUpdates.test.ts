import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { promisify } from "node:util";
import { needsNewerNode } from "./installRelease";
import { releaseUpdates } from "./releaseUpdates";
import { appOf, markFailed, releaseFolder } from "./releases";

interface Published {
  version: string;
  engines?: { node: string };
  integrity?: string;
  packageVersion?: string;
}

async function tarballOf(root: string, release: Published): Promise<Buffer> {
  const folder = await mkdtemp(join(root, "pack-"));
  const packed = join(folder, "package");
  await mkdir(join(packed, "dist"), { recursive: true });
  await writeFile(
    join(packed, "package.json"),
    JSON.stringify({
      name: "conotes",
      version: release.packageVersion ?? release.version,
    }),
  );
  await writeFile(join(packed, "dist", "app.mjs"), "export {};\n");
  await promisify(execFile)("tar", ["-czf", "release.tgz", "package"], {
    cwd: folder,
  });
  return readFile(join(folder, "release.tgz"));
}

async function registry(published: Published[]): Promise<{
  url: string;
  releases: string;
}> {
  const root = await mkdtemp(join(tmpdir(), "conotes-registry-"));
  after(() => rm(root, { recursive: true, force: true }));
  const tarballs = new Map<string, Buffer>();
  for (const release of published) {
    tarballs.set(release.version, await tarballOf(root, release));
  }
  const server = createServer((request, response) => {
    const [, folder, name = ""] = (request.url ?? "").split("/");
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    if (folder === "files") {
      response.end(tarballs.get(name.replace(/\.tgz$/, "")));
      return;
    }
    const release =
      name === "latest"
        ? published.at(-1)
        : published.find((item) => item.version === name);
    if (release === undefined) {
      response.writeHead(404).end("{}");
      return;
    }
    const bytes = tarballs.get(release.version) ?? Buffer.alloc(0);
    response.end(
      JSON.stringify({
        name: "conotes",
        version: release.version,
        ...(release.engines === undefined ? {} : { engines: release.engines }),
        dist: {
          tarball: `http://127.0.0.1:${String(port)}/files/${release.version}.tgz`,
          integrity:
            release.integrity ??
            `sha512-${createHash("sha512").update(bytes).digest("base64")}`,
        },
      }),
    );
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  after(
    () =>
      new Promise<void>((done) => {
        server.close(() => {
          done();
        });
      }),
  );
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${String(port)}`,
    releases: join(root, "releases"),
  };
}

function updatesFor(npm: { url: string; releases: string }) {
  return releaseUpdates(
    { folder: npm.releases, running: "0.2.0" },
    () => undefined,
    npm.url,
  );
}

test("the newest release installs next to the running one, and older ones go", async () => {
  const npm = await registry([{ version: "0.3.0" }]);
  await mkdir(join(npm.releases, "0.1.0"), { recursive: true });
  await mkdir(join(npm.releases, "0.2.0"), { recursive: true });
  const updates = updatesFor(npm);
  assert.deepEqual(await updates.latest(false), {
    version: "0.3.0",
    needsImage: false,
    failed: false,
  });
  await updates.install("0.3.0");
  await access(appOf(releaseFolder(npm.releases, "0.3.0")));
  assert.deepEqual((await readdir(npm.releases)).toSorted(), [
    "0.2.0",
    "0.3.0",
  ]);
});

test("checking again finds a release that came out since the last look", async () => {
  const published = [{ version: "0.3.0" }];
  const npm = await registry(published);
  const updates = updatesFor(npm);
  assert.equal((await updates.latest(false)).version, "0.3.0");
  published.push({ version: "0.4.0" });
  assert.equal((await updates.latest(false)).version, "0.3.0");
  assert.equal((await updates.latest(true)).version, "0.4.0");
  assert.equal((await updates.latest(false)).version, "0.4.0");
});

test("a download that does not match its checksum or its version is not installed", async () => {
  const npm = await registry([
    { version: "0.3.0", integrity: `sha512-${"A".repeat(86)}==` },
    { version: "0.4.0", packageVersion: "0.5.0" },
  ]);
  const updates = updatesFor(npm);
  await assert.rejects(updates.install("0.3.0"), /does not match its checksum/);
  await assert.rejects(updates.install("0.4.0"), /is not CoNotes 0\.4\.0/);
  await assert.rejects(updates.install("0.9.0"), /answered 404/);
  assert.deepEqual(await readdir(npm.releases), []);
});

test("a release that needs a newer Node asks for a new image instead of installing", async () => {
  const npm = await registry([
    { version: "0.3.0", engines: { node: ">=99.0" } },
  ]);
  const updates = updatesFor(npm);
  assert.equal((await updates.latest(false)).needsImage, true);
  await assert.rejects(updates.install("0.3.0"), /Update the image/);
  await assert.rejects(access(npm.releases));
});

test("a release that failed to start is reported, and installing it again clears that", async () => {
  const npm = await registry([{ version: "0.3.0" }]);
  const updates = updatesFor(npm);
  await updates.install("0.3.0");
  await markFailed(npm.releases, "0.3.0");
  assert.equal((await updates.latest(false)).failed, true);
  await updates.install("0.3.0");
  assert.equal((await updates.latest(false)).failed, false);
});

test("Node version ranges other than a plain minimum count as needing a new image", () => {
  assert.equal(needsNewerNode(undefined, "22.13.0"), false);
  assert.equal(needsNewerNode(">=22.13", "22.13.0"), false);
  assert.equal(needsNewerNode(">=22.13.1", "22.20.0"), false);
  assert.equal(needsNewerNode(">=22.14", "22.13.0"), true);
  assert.equal(needsNewerNode(">=24", "22.20.0"), true);
  assert.equal(needsNewerNode("^22 || ^24", "22.20.0"), true);
});
