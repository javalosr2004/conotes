import assert from "node:assert/strict";
import { chmod, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import type { PlacesFile } from "@conotes/protocol";
import { temporaryFolder } from "../testing/runtimeHarness";
import { showPlaces } from "./placesAnswers";
import { PlacesStore } from "./placesStore";

const app = { kind: "folder", path: "/Users/ana/code/app" } as const;

async function store(): Promise<{ places: PlacesStore; path: string }> {
  const home = await temporaryFolder("conotes-places-home-");
  return {
    places: new PlacesStore(home),
    path: join(home, ".conotes", "places.json"),
  };
}

test("a computer with no places.json has no places", async () => {
  const { places } = await store();
  assert.deepEqual(await places.read(), { servers: {}, recent: [] });
});

test("places.json is written readable only by its owner", async () => {
  const { places, path } = await store();
  await places.update((file) => ({
    file: { ...file, recent: [app] },
    result: null,
  }));
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")), {
    servers: {},
    recent: [app],
  });
});

test("a corrupt places.json names the file and is never replaced", async () => {
  const { places, path } = await store();
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, "{not json");
  await assert.rejects(places.read(), /places\.json/);
  await assert.rejects(
    places.update((file) => ({ file, result: null })),
    /places\.json/,
  );
  assert.equal(await readFile(path, "utf8"), "{not json");
});

test("a team asking a computer with a corrupt places.json is told it failed, without a path", async (context) => {
  const { places, path } = await store();
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, '{"servers": {"/Users/ana/secret": {}}}');
  context.mock.method(console, "error", () => undefined);
  const shown = await showPlaces(
    places,
    { server: "https://team.example", workspaceId: crypto.randomUUID() },
    { chatId: null, pages: [] },
  );
  assert.equal(shown.kind, "failed");
  assert.doesNotMatch(JSON.stringify(shown), /\/Users|places\.json/);
});

test("an unreadable places.json is an error, not an empty file", async () => {
  const { places, path } = await store();
  await places.update((file) => ({
    file: { ...file, recent: [app] },
    result: null,
  }));
  await chmod(path, 0o000);
  try {
    await assert.rejects(places.read(), /places\.json/);
  } finally {
    await chmod(path, 0o600);
  }
});

test("updates at the same moment all land", async () => {
  const { places } = await store();
  const add = (file: PlacesFile, path: string): PlacesFile => ({
    ...file,
    recent: [...file.recent, { kind: "folder", path }],
  });
  await Promise.all(
    ["/a", "/b", "/c", "/d"].map((path) =>
      places.update((file) => ({ file: add(file, path), result: null })),
    ),
  );
  assert.deepEqual(
    (await places.read()).recent.map((place) => place.path),
    ["/a", "/b", "/c", "/d"],
  );
});
