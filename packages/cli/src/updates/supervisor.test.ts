import assert from "node:assert/strict";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { appOf, releaseFolder } from "./releases";
import type { Release } from "./releases";
import { restartCode, supervise } from "./supervisor";

interface Setup {
  root: string;
  releases: string;
  image: Release;
  app: (folder: string, name: string, body: string) => Promise<string>;
  release: (version: string, body: string) => Promise<string>;
  ran: () => Promise<string[]>;
}

async function setup(imageBody: (releases: string) => string): Promise<Setup> {
  const root = await mkdtemp(join(tmpdir(), "conotes-supervise-"));
  after(() => rm(root, { recursive: true, force: true }));
  const releases = join(root, "releases");
  const log = join(root, "ran.log");
  const app = async (
    folder: string,
    name: string,
    body: string,
  ): Promise<string> => {
    await mkdir(join(folder, "dist"), { recursive: true });
    await writeFile(
      appOf(folder),
      [
        'import { appendFileSync, copyFileSync } from "node:fs";',
        `const log = ${JSON.stringify(log)};`,
        `const line = [${JSON.stringify(name)}, ...process.argv.slice(2)];`,
        'appendFileSync(log, line.join(" ") + "\\n");',
        body,
      ].join("\n"),
    );
    return appOf(folder);
  };
  const image = await app(join(root, "image"), "image", imageBody(releases));
  return {
    root,
    releases,
    image: { version: "0.2.0", app: image },
    app,
    release: (version, body) =>
      app(releaseFolder(releases, version), version, body),
    ran: async () =>
      (await readFile(log, "utf8").catch(() => "")).split("\n").filter(Boolean),
  };
}

const readyThenExit = (code: number): string =>
  `process.send("ready"); process.exit(${String(code)});`;

function failedMarkerOf(run: Setup, version: string): string {
  return join(releaseFolder(run.releases, version), "failed");
}

test("with no newer release the image runs, and its exit code is the supervisor's", async () => {
  const run = await setup(() => readyThenExit(3));
  await run.release("0.1.0", readyThenExit(0));
  await mkdir(join(run.releases, "not-a-version", "dist"), { recursive: true });
  assert.equal(await supervise(run.releases, run.image, []), 3);
  assert.deepEqual(await run.ran(), ["image"]);
});

test("the newest release runs with the same arguments", async () => {
  const run = await setup(() => readyThenExit(0));
  await run.release("0.3.0", readyThenExit(0));
  await run.release("0.10.0", readyThenExit(0));
  const args = ["serve", "--team", "x"];
  assert.equal(await supervise(run.releases, run.image, args), 0);
  assert.deepEqual(await run.ran(), ["0.10.0 serve --team x"]);
});

test("the image hands over to a release it installed when it exits to restart", async () => {
  const run = await setup(
    (releases) =>
      `copyFileSync(process.env.STAGED, ${JSON.stringify(appOf(releaseFolder(releases, "0.3.0")))});\n${readyThenExit(restartCode)}`,
  );
  process.env.STAGED = await run.app(
    join(run.root, "staged"),
    "0.3.0",
    readyThenExit(0),
  );
  await mkdir(join(releaseFolder(run.releases, "0.3.0"), "dist"), {
    recursive: true,
  });
  assert.equal(await supervise(run.releases, run.image, []), 0);
  assert.deepEqual(await run.ran(), ["image", "0.3.0"]);
});

test("a release that exits before it is ready is marked failed and the one before it starts", async () => {
  const run = await setup(() => readyThenExit(0));
  await run.release("0.3.0", "process.exit(1);");
  assert.equal(await supervise(run.releases, run.image, []), 0);
  assert.deepEqual(await run.ran(), ["0.3.0", "image"]);
  await access(failedMarkerOf(run, "0.3.0"));
  assert.equal(await supervise(run.releases, run.image, []), 0);
  assert.deepEqual(await run.ran(), ["0.3.0", "image", "image"]);
});

test("a release that crashes after it was ready is not blamed", async () => {
  const run = await setup(() => readyThenExit(0));
  await run.release("0.3.0", readyThenExit(1));
  assert.equal(await supervise(run.releases, run.image, []), 1);
  await assert.rejects(access(failedMarkerOf(run, "0.3.0")));
});

test("a release that once started is not blamed when a later start fails", async () => {
  const run = await setup(() => readyThenExit(0));
  await run.release("0.3.0", readyThenExit(0));
  assert.equal(await supervise(run.releases, run.image, []), 0);
  await run.release("0.3.0", "process.exit(7);");
  assert.equal(await supervise(run.releases, run.image, []), 7);
  await assert.rejects(access(failedMarkerOf(run, "0.3.0")));
  assert.deepEqual(await run.ran(), ["0.3.0", "0.3.0"]);
});

test("a stop signal reaches the server, and the supervisor ends with it", async () => {
  const run = await setup(
    () =>
      'process.on("SIGTERM", () => process.exit(0)); appendFileSync(log, "listening\\n"); process.send("ready"); setInterval(() => {}, 1000);',
  );
  const ended = supervise(run.releases, run.image, []);
  for (let tries = 0; tries < 500; tries++) {
    if ((await run.ran()).includes("listening")) break;
    await new Promise((done) => setTimeout(done, 10));
  }
  process.kill(process.pid, "SIGTERM");
  assert.equal(await ended, 0);
  assert.deepEqual(await run.ran(), ["image", "listening"]);
});
