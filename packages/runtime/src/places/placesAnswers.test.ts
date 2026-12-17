import assert from "node:assert/strict";
import { mkdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import type { Place, PlacesAnswer } from "@conotes/protocol";
import { temporaryFolder } from "../testing/runtimeHarness";
import { answerPlaces } from "./placesAnswers";
import { PlacesStore } from "./placesStore";

const workspaceId = "9b2f7c0e-3d4a-4f6b-8a1c-2e5d7f9a0b11";
const chatId = "5a6b7c8d-9e0f-4a1b-9c2d-3e4f5a6b7c8d";

async function computer() {
  const home = join(
    await realpath(await temporaryFolder("conotes-answers-")),
    "home",
  );
  const app = join(home, "code", "app");
  await mkdir(app, { recursive: true });
  await mkdir(join(home, ".conotes"));
  await mkdir(join(home, ".ssh"));
  await writeFile(join(home, "todo.txt"), "todo\n");
  await writeFile(join(home, "code", ".env"), "KEY=1\n");
  await writeFile(join(home, "code", "spec.md"), "# Spec\n");
  const store = new PlacesStore(home);
  const choose = (places: Place[]): Promise<PlacesAnswer> =>
    answerPlaces(
      store,
      {
        server: "local",
        workspaceId,
        chatId,
        pages: [],
        change: { kind: "chat", places },
      },
      home,
    );
  return { home, app, store, choose };
}

const folder = (path: string): Place => ({ kind: "folder", path });

function refusal(answer: PlacesAnswer): string {
  if (answer.kind === "shown") assert.fail("the place was accepted");
  return answer.message;
}

test("the home folder, the disk, hidden, system and CoNotes' own folders are refused as places", async () => {
  const { home, app, choose, store } = await computer();
  const refused: [Place, RegExp][] = [
    [folder(home), /not the whole home folder/],
    [folder("/"), /not the whole disk/],
    [folder(join(home, ".conotes")), /hidden or system folders/],
    [folder(join(home, ".ssh")), /hidden or system folders/],
    [folder("/etc"), /hidden or system folders/],
    [folder(dirname(home)), /CoNotes’ own settings/],
    [folder(`${app}/../../.ssh`), /hidden or system folders/],
    [{ kind: "file", path: join(home, "todo.txt") }, /whole home folder/],
    [{ kind: "file", path: join(home, "code", ".env") }, /hidden/],
    [folder(join(home, "missing")), /That folder does not exist/],
    [{ kind: "file", path: app }, /That file does not exist/],
  ];
  for (const [place, reason] of refused) {
    assert.match(refusal(await choose([place])), reason, place.path);
  }
  assert.deepEqual((await store.read()).servers, {});
});

test("places are stored by real path", async () => {
  const { home, app, choose, store } = await computer();
  await symlink(app, join(home, "app-link"));
  const answer = await choose([
    folder(join(home, "app-link")),
    folder(app),
    { kind: "file", path: `${app}/../spec.md` },
  ]);
  assert.equal(answer.kind, "shown");
  const chats = (await store.read()).servers.local?.[workspaceId]?.chats;
  assert.deepEqual(chats?.[chatId], [
    folder(app),
    { kind: "file", path: join(home, "code", "spec.md") },
  ]);
});

test("a chosen place that is gone can stay in the list", async () => {
  const { home, app, choose } = await computer();
  const lib = join(home, "code", "lib");
  await mkdir(lib);
  assert.equal((await choose([folder(lib)])).kind, "shown");
  await rm(lib, { recursive: true });
  const answer = await choose([folder(lib), folder(app)]);
  if (answer.kind === "failed") assert.fail(answer.message);
  assert.deepEqual(
    answer.view.places.map((place) => [place.path, place.missing]),
    [
      [lib, true],
      [app, false],
    ],
  );
});
