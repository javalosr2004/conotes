import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { test } from "node:test";
import type { Place } from "@conotes/protocol";
import { sessionRecordSchema } from "../agents/fake/scenario";
import type { FakeAgent } from "../agents/fake/fakeAgentCommand";
import { RuntimeHarness, temporaryFolder } from "../testing/runtimeHarness";
import { PlacesStore } from "./placesStore";
import { changePlaces } from "./resolvePlaces";
import { stickPlaces } from "./turnPlaces";

const workspaceId = "9b2f7c0e-3d4a-4f6b-8a1c-2e5d7f9a0b11";
const page = "0f8e1d2c-3b4a-4c5d-8e6f-7a8b9c0d1e2f";
const sayWhere: FakeAgent = { scenario: { steps: [{ type: "sayWhere" }] } };

interface Computer {
  harness: RuntimeHarness;
  store: PlacesStore;
  app: string;
  lib: string;
  spec: string;
}

async function computer(agent: FakeAgent = sayWhere): Promise<Computer> {
  const code = await realpath(await temporaryFolder("conotes-code-"));
  const app = join(code, "app");
  const lib = join(code, "lib");
  await mkdir(join(app, ".git"), { recursive: true });
  await writeFile(join(app, ".git", "HEAD"), "ref: refs/heads/main\n");
  await mkdir(lib);
  const spec = join(code, "spec.md");
  await writeFile(spec, "# Spec\n");
  const harness = await RuntimeHarness.start({ fake: agent });
  const store = new PlacesStore(harness.home);
  await harness.restart(
    { fake: agent },
    { places: { store, server: "local", workspaceId } },
  );
  return { harness, store, app, lib, spec };
}

async function choose(
  store: PlacesStore,
  chatId: string | null,
  change: Parameters<typeof changePlaces>[1]["change"],
): Promise<void> {
  await store.update((file) => ({
    file: changePlaces(file, {
      server: "local",
      workspaceId,
      chatId,
      pages: [page],
      change,
    }).file,
    result: null,
  }));
}

const folder = (path: string): Place => ({ kind: "folder", path });

async function said(
  harness: RuntimeHarness,
  chatId: string,
  pages: string[] = [page],
): Promise<{ text: string; sessionId: string }> {
  const turnId = harness.startTurn(chatId, "fake", { pages });
  const ended = await harness.wait("turn.ended", (m) => m.turnId === turnId);
  assert.equal(ended.result.kind, "finished", JSON.stringify(ended.result));
  const text = harness
    .events(turnId)
    .flatMap((event) =>
      typeof event === "object" &&
      event !== null &&
      "type" in event &&
      event.type === "text.delta" &&
      "delta" in event
        ? [String(event.delta)]
        : [],
    )
    .join("");
  const ready = await harness.wait("session.ready", (m) => m.turnId === turnId);
  return { text, sessionId: ready.sessionId };
}

async function sessionRecord(harness: RuntimeHarness, sessionId: string) {
  return sessionRecordSchema.parse(
    JSON.parse(
      await readFile(join(harness.stateDir, `${sessionId}.json`), "utf8"),
    ),
  );
}

test("the first folder is the working directory, the rest and the workspace are extra folders", async () => {
  const { harness, store, app, lib, spec } = await computer();
  const chatId = randomUUID();
  await choose(store, chatId, {
    kind: "chat",
    places: [folder(app), { kind: "file", path: spec }, folder(lib)],
  });
  const { text, sessionId } = await said(harness, chatId);
  assert.equal(text, `Working in ${app} with ${lib}, ${harness.folder}`);
  const record = await sessionRecord(harness, sessionId);
  assert.equal(record.cwd, app);
  assert.deepEqual(record.additionalDirectories, [lib, harness.folder]);
  const prompt = record.history.find((step) => step.type === "userText");
  assert.ok(prompt?.type === "userText");
  assert.match(
    prompt.text,
    new RegExp(`Read these files when they help: ${spec}`),
  );
  assert.match(prompt.text, new RegExp(`pages live in ${harness.folder}`));
});

test("with no places the agent works in the workspace, as before", async () => {
  const { harness } = await computer();
  const { text, sessionId } = await said(harness, randomUUID());
  assert.equal(text, `Working in ${harness.folder}`);
  const record = await sessionRecord(harness, sessionId);
  assert.equal(record.additionalDirectories, undefined);
});

test("a new chat starts with the page's default and keeps it", async () => {
  const { harness, store, app, lib } = await computer();
  await choose(store, null, {
    kind: "default",
    level: "page",
    places: [folder(app)],
  });
  const chatId = randomUUID();
  assert.match(
    (await said(harness, chatId)).text,
    new RegExp(`^Working in ${app}`),
  );
  await choose(store, null, {
    kind: "default",
    level: "page",
    places: [folder(lib)],
  });
  assert.match(
    (await said(harness, chatId)).text,
    new RegExp(`^Working in ${app}`),
  );
  assert.match(
    (await said(harness, randomUUID())).text,
    new RegExp(`^Working in ${lib}`),
  );
});

test("moving a chat to another folder reopens its session there", async () => {
  const { harness, store, app, lib } = await computer();
  const chatId = randomUUID();
  await choose(store, chatId, { kind: "chat", places: [folder(app)] });
  const first = await said(harness, chatId);
  await choose(store, chatId, { kind: "chat", places: [folder(lib)] });
  const turnId = harness.startTurn(chatId, "fake", {
    pages: [page],
    resume: first.sessionId,
  });
  await harness.wait("turn.ended", (m) => m.turnId === turnId);
  assert.equal((await sessionRecord(harness, first.sessionId)).cwd, lib);
});

test("an agent that takes no extra folders works in the first one only", async () => {
  const { harness, store, app, lib } = await computer({
    ...sayWhere,
    extraFolders: false,
  });
  const chatId = randomUUID();
  await choose(store, chatId, {
    kind: "chat",
    places: [folder(app), folder(lib)],
  });
  assert.equal((await said(harness, chatId)).text, `Working in ${app}`);
  const status = await harness.wait("runtime.status", (m) =>
    m.status.agents.some((agent) => agent.extraFolders === false),
  );
  assert.ok(status);
});

test("a chat whose folder is gone fails and says which folder", async () => {
  const { harness, store, app } = await computer();
  const chatId = randomUUID();
  await choose(store, chatId, { kind: "chat", places: [folder(app)] });
  await rm(app, { recursive: true });
  const turnId = harness.startTurn(chatId, "fake", { pages: [page] });
  const ended = await harness.wait("turn.ended", (m) => m.turnId === turnId);
  assert.deepEqual(ended.result, {
    kind: "failed",
    error: `The folder “${basename(app)}” is gone. Choose another for this chat in its folder chip.`,
  });
});

test("the team sees labels, never paths", async () => {
  const { harness, store, app, spec } = await computer();
  const chatId = randomUUID();
  await choose(store, chatId, {
    kind: "chat",
    places: [folder(app), { kind: "file", path: spec }],
  });
  const requestId = randomUUID();
  harness.send({
    v: 1,
    type: "places.show",
    requestId,
    request: { chatId, pages: [page] },
  });
  const shown = await harness.wait(
    "places.shown",
    (m) => m.requestId === requestId,
  );
  assert.deepEqual(shown.answer, {
    kind: "shown",
    places: [
      { kind: "folder", name: "app", branch: "main", missing: false },
      { kind: "file", name: "spec.md", branch: null, missing: false },
    ],
    from: "chat",
    fromPage: null,
  });
  assert.ok(!JSON.stringify(shown).includes(app));
});

test("deleting a chat forgets its places", async () => {
  const { harness, store, app } = await computer();
  const chatId = randomUUID();
  await choose(store, chatId, { kind: "chat", places: [folder(app)] });
  harness.send({ v: 1, type: "chat.deleted", chatId });
  for (let tries = 0; tries < 50; tries += 1) {
    const chats = (await store.read()).servers.local?.[workspaceId]?.chats;
    if (chats?.[chatId] === undefined) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail("the chat's places were kept");
});

test("allowing workspace changes also allows changes inside the chat's folders", async () => {
  const code = await realpath(await temporaryFolder("conotes-elsewhere-"));
  const editIn = (path: string): FakeAgent => ({
    scenario: {
      steps: [
        {
          type: "permission",
          toolCallId: "edit-1",
          title: "Edit",
          kind: "edit",
          locations: [{ path }],
        },
        { type: "text", text: "Edited." },
      ],
    },
  });
  const { harness, store, app } = await computer(
    editIn(join("/elsewhere", "main.ts")),
  );
  harness.send({
    v: 1,
    type: "runtime.configure",
    change: {
      kind: "permissions",
      permissionDefault: "allow-workspace-changes",
    },
  });
  await harness.wait(
    "runtime.status",
    (m) => m.status.permissionDefault === "allow-workspace-changes",
  );
  const chatId = randomUUID();
  await choose(store, chatId, { kind: "chat", places: [folder(app)] });
  await harness.restart(
    { fake: editIn(join(app, "main.ts")) },
    { places: { store, server: "local", workspaceId } },
  );
  const inside = harness.startTurn(chatId, "fake", { pages: [page] });
  await harness.wait("turn.ended", (m) => m.turnId === inside);
  assert.ok(
    !harness
      .events(inside)
      .some((event) => JSON.stringify(event).includes("permission.asked")),
  );
  await harness.restart(
    { fake: editIn(join(code, "main.ts")) },
    { places: { store, server: "local", workspaceId } },
  );
  const outside = harness.startTurn(chatId, "fake", { pages: [page] });
  await harness.wait(
    "turn.event",
    (m) => m.turnId === outside && m.event.type === "permission.asked",
  );
  harness.send({ v: 1, type: "turn.cancel", chatId, turnId: outside });
  await harness.wait("turn.ended", (m) => m.turnId === outside);
});

test("a turn that cannot read places.json tells the server a fixed message, never the path or its contents", async () => {
  const { harness } = await computer();
  await mkdir(join(harness.home, ".conotes"), { recursive: true });
  await writeFile(
    join(harness.home, ".conotes", "places.json"),
    '{"servers":{"local":{"w":{"chats":{"c":[{"kind":"folder","path":"/Users/ana/clients/acme-merger"}]}}}}, oops',
    { mode: 0o600 },
  );
  const turnId = harness.startTurn(randomUUID(), "fake", { pages: [] });
  const ended = await harness.wait("turn.ended", (m) => m.turnId === turnId);
  assert.deepEqual(ended.result, {
    kind: "failed",
    error: "This computer could not read where its agents work",
  });
});

test("places.json keeps the 500 chats used most recently", async () => {
  const home = await temporaryFolder("conotes-chats-");
  const store = new PlacesStore(home);
  const places = { store, server: "https://team.example", workspaceId };
  await store.update((file) => ({
    file: changePlaces(file, {
      ...places,
      chatId: null,
      pages: [],
      change: {
        kind: "default",
        level: "workspace",
        places: [folder(join(home, "code"))],
      },
    }).file,
    result: null,
  }));
  const chats = Array.from({ length: 501 }, () => randomUUID());
  const first = chats[0] ?? "";
  for (const chatId of chats.slice(0, 500)) {
    await stickPlaces(places, chatId, []);
  }
  await stickPlaces(places, first, []);
  await stickPlaces(places, chats[500] ?? "", []);
  const kept = Object.keys(
    (await store.read()).servers[places.server]?.[workspaceId]?.chats ?? {},
  );
  assert.equal(kept.length, 500);
  assert.ok(kept.includes(first));
  assert.ok(!kept.includes(chats[1] ?? ""));
});
