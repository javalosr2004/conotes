import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlacesChange, PlacesFile } from "@conotes/protocol";
import { changePlaces, resolvePlaces, workspacePlaces } from "./resolvePlaces";

const scope = {
  server: "local",
  workspaceId: "9b2f7c0e-3d4a-4f6b-8a1c-2e5d7f9a0b11",
};
const chat = "5a6b7c8d-9e0f-4a1b-9c2d-3e4f5a6b7c8d";
const page = "0f8e1d2c-3b4a-4c5d-8e6f-7a8b9c0d1e2f";
const parent = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const top = "7e8f9a0b-1c2d-4e3f-a4b5-c6d7e8f9a0b1";
const folder = (path: string) => ({ kind: "folder", path }) as const;
const app = folder("/code/app");
const lib = folder("/code/lib");
const docs = folder("/docs");
const spec = { kind: "file", path: "/docs/spec.pdf" } as const;
const empty: PlacesFile = { servers: {}, recent: [] };

function apply(
  file: PlacesFile,
  change: PlacesChange,
  pages: string[] = [page, parent, top],
) {
  return changePlaces(file, { ...scope, chatId: chat, pages, change });
}

function settled(steps: [PlacesChange, string[]?][]): PlacesFile {
  return steps.reduce(
    (file, [change, pages]) => apply(file, change, pages).file,
    empty,
  );
}

function at(file: PlacesFile, pages: string[], chatId: string | null = chat) {
  return resolvePlaces(workspacePlaces(file, scope), chatId, pages);
}

test("with nothing set a chat works nowhere in particular", () => {
  assert.deepEqual(at(empty, [page]), {
    places: [],
    from: "none",
    fromPage: null,
  });
});

test("the most specific level with a list wins and replaces the others", () => {
  let file = settled([
    [{ kind: "default", level: "workspace", places: [docs] }],
  ]);
  const chain = [page, parent, top];
  assert.deepEqual(at(file, chain), {
    places: [docs],
    from: "workspace",
    fromPage: null,
  });
  file = apply(
    file,
    { kind: "default", level: "folder", places: [lib, spec] },
    [top],
  ).file;
  assert.deepEqual(at(file, chain), {
    places: [lib, spec],
    from: "folder",
    fromPage: top,
  });
  file = apply(file, { kind: "default", level: "folder", places: [app] }, [
    parent,
    top,
  ]).file;
  assert.deepEqual(at(file, chain).places, [app]);
  assert.equal(at(file, chain).fromPage, parent);
  file = apply(file, {
    kind: "default",
    level: "page",
    places: [docs, app],
  }).file;
  assert.deepEqual(at(file, chain), {
    places: [docs, app],
    from: "page",
    fromPage: page,
  });
  assert.deepEqual(at(file, [parent, top]).places, [app]);
  file = apply(file, { kind: "chat", places: [lib] }).file;
  assert.deepEqual(at(file, chain), {
    places: [lib],
    from: "chat",
    fromPage: null,
  });
  assert.deepEqual(at(file, chain, null).places, [docs, app]);
});

test("a page default covers only its page, a folder default the pages under it too", () => {
  const file = settled([
    [{ kind: "default", level: "page", places: [app] }, [parent, top]],
  ]);
  assert.deepEqual(at(file, [parent, top], null).places, [app]);
  assert.deepEqual(at(file, [page, parent, top], null).places, []);
});

test("an emptied chat list sticks instead of falling back to defaults", () => {
  const file = settled([
    [{ kind: "default", level: "workspace", places: [docs] }],
    [{ kind: "chat", places: [] }],
  ]);
  assert.deepEqual(at(file, [page]), {
    places: [],
    from: "chat",
    fromPage: null,
  });
});

test("clearing a default lets the next level show through", () => {
  const file = settled([
    [{ kind: "default", level: "workspace", places: [docs] }],
    [{ kind: "default", level: "page", places: [app] }],
    [{ kind: "default", level: "page", places: null }],
  ]);
  assert.deepEqual(at(file, [page], null).places, [docs]);
});

test("the first pick in a workspace with no default becomes its default", () => {
  const first = apply(empty, { kind: "chat", places: [app] });
  assert.equal(first.madeDefault, true);
  assert.deepEqual(workspacePlaces(first.file, scope).workspace, [app]);
  const second = apply(first.file, { kind: "chat", places: [app, lib] });
  assert.equal(second.madeDefault, false);
  assert.deepEqual(workspacePlaces(second.file, scope).workspace, [app]);
});

test("an undone first pick leaves an empty workspace default, so later picks stay in their chat", () => {
  const first = apply(empty, { kind: "chat", places: [app] });
  const undone = apply(first.file, {
    kind: "default",
    level: "workspace",
    places: [],
  });
  const again = apply(undone.file, { kind: "chat", places: [app, lib] });
  assert.equal(again.madeDefault, false);
  assert.deepEqual(workspacePlaces(again.file, scope).workspace, []);
  assert.deepEqual(at(again.file, [page], null), {
    places: [],
    from: "workspace",
    fromPage: null,
  });
});

test("a pick never becomes the default where a page or folder already has one", () => {
  const file = settled([
    [{ kind: "default", level: "folder", places: [docs] }, [top]],
  ]);
  const picked = apply(file, { kind: "chat", places: [app] });
  assert.equal(picked.madeDefault, false);
  assert.equal(workspacePlaces(picked.file, scope).workspace, undefined);
});

test("removing or reordering is not a first pick", () => {
  const file: PlacesFile = {
    servers: {
      local: {
        [scope.workspaceId]: {
          folders: {},
          pages: {},
          chats: { [chat]: [app, lib] },
        },
      },
    },
    recent: [],
  };
  for (const places of [[lib, app], [app], []]) {
    assert.equal(apply(file, { kind: "chat", places }).madeDefault, false);
  }
});

test("added places go to the front of recents, once each, ten at most", () => {
  let file = empty;
  for (let index = 0; index < 12; index += 1) {
    file = apply(file, {
      kind: "chat",
      places: [folder(`/f${String(index)}`)],
    }).file;
  }
  file = apply(file, {
    kind: "chat",
    places: [folder("/f11"), folder("/f3")],
  }).file;
  assert.deepEqual(
    file.recent.map((place) => place.path),
    ["/f3", "/f11", "/f10", "/f9", "/f8", "/f7", "/f6", "/f5", "/f4", "/f2"],
  );
});

test("places are kept per server and workspace", () => {
  const file = settled([
    [{ kind: "default", level: "workspace", places: [app] }],
  ]);
  const other = {
    server: "https://team.example",
    workspaceId: scope.workspaceId,
  };
  assert.deepEqual(resolvePlaces(workspacePlaces(file, other), null, []), {
    places: [],
    from: "none",
    fromPage: null,
  });
});
