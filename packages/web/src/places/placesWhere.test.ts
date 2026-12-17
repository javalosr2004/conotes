import assert from "node:assert/strict";
import { test } from "node:test";
import type { TreeEntry } from "@conotes/protocol";
import {
  chipText,
  labelOfView,
  onlyFirstNote,
  pagesAt,
  pickerHint,
  pickerUrl,
  pickRequest,
} from "./placesWhere";

const ids = {
  roadmap: "11111111-1111-4111-8111-111111111111",
  q1: "22222222-2222-4222-8222-222222222222",
  week: "33333333-3333-4333-8333-333333333333",
};

function page(path: string, id: string | null): [string, TreeEntry] {
  return [path, { kind: "page", path, id, title: path }];
}

test("a page's chain is the page then every page above it, nearest first", () => {
  const tree = {
    entries: new Map([
      page("Roadmap.md", ids.roadmap),
      page("Roadmap/Q1.md", ids.q1),
      page("Roadmap/Q1/Week.md", ids.week),
    ]),
    order: {},
  };
  assert.deepEqual(pagesAt(tree, ids.week), [ids.week, ids.q1, ids.roadmap]);
  assert.deepEqual(pagesAt(tree, ids.roadmap), [ids.roadmap]);
  assert.deepEqual(pagesAt(tree, null), []);
  assert.deepEqual(pagesAt(tree, "44444444-4444-4444-8444-444444444444"), []);
});

test("the chip says where the agent works: the first folder and its branch, then how many more", () => {
  const app = {
    kind: "folder",
    name: "app",
    branch: "main",
    missing: false,
  } as const;
  const notes = {
    kind: "file",
    name: "notes.md",
    branch: null,
    missing: false,
  } as const;
  assert.equal(chipText([]), "in this workspace");
  assert.equal(chipText([app]), "in app · main");
  assert.equal(chipText([app, notes]), "in app · main +1");
  assert.equal(chipText([notes]), "in this workspace +1");
  assert.equal(
    chipText([{ ...app, branch: null, missing: true }]),
    "app is gone",
  );
});

test("a place shown on this computer is named by its last folder", () => {
  assert.deepEqual(
    labelOfView({
      kind: "folder",
      path: "/Users/ana/code/app",
      branch: "main",
      missing: false,
    }),
    { kind: "folder", name: "app", branch: "main", missing: false },
  );
  assert.equal(
    labelOfView({
      kind: "folder",
      path: "C:\\code\\app",
      branch: null,
      missing: false,
    }).name,
    "app",
  );
  assert.equal(
    labelOfView({ kind: "folder", path: "/", branch: null, missing: false })
      .name,
    "Disk",
  );
});

test("the home's link tells a team page which computer is this one and where to pick its folders", () => {
  const runtimeId = "55555555-5555-4555-8555-555555555555";
  assert.deepEqual(
    pickerHint(
      `#computer=${runtimeId}&picker=${encodeURIComponent("http://127.0.0.1:4100")}`,
    ),
    { runtimeId, picker: "http://127.0.0.1:4100" },
  );
  assert.equal(
    pickerHint(
      `#computer=${runtimeId}&picker=${encodeURIComponent("https://evil.example")}`,
    ),
    null,
  );
  assert.equal(
    pickerHint(
      `#computer=${runtimeId}&picker=${encodeURIComponent("http://127.0.0.1:4100/x")}`,
    ),
    null,
  );
  assert.equal(
    pickerHint(`#picker=${encodeURIComponent("http://127.0.0.1:4100")}`),
    null,
  );
  assert.equal(pickerHint(""), null);
});

test("the pick page reads which chat it picks for, and nothing else", () => {
  const request = {
    server: "https://team.example",
    workspaceId: ids.roadmap,
    chatId: ids.q1,
    pages: [ids.week, ids.roadmap],
  };
  const url = pickerUrl("http://127.0.0.1:4100", request);
  assert.ok(url.startsWith("http://127.0.0.1:4100/places#"));
  assert.deepEqual(pickRequest(new URL(url).hash), request);
  assert.deepEqual(
    pickRequest(
      new URL(pickerUrl("http://127.0.0.1:4100", { ...request, pages: [] }))
        .hash,
    ),
    { ...request, pages: [] },
  );
  assert.equal(pickRequest("#server=https%3A%2F%2Fteam.example"), null);
  assert.equal(pickRequest("#server=javascript%3Ax&workspace=" + ids.q1), null);
});

test("the chip warns when the agent can use only the first of several folders", () => {
  const folder = (name: string) =>
    ({ kind: "folder", name, branch: null, missing: false }) as const;
  const file = {
    kind: "file",
    name: "brief.md",
    branch: null,
    missing: false,
  } as const;
  const both = [folder("app"), folder("site")];
  assert.equal(
    onlyFirstNote(both, "Fake narrow"),
    "Fake narrow can only work in the first folder",
  );
  assert.equal(onlyFirstNote(both, null), null);
  assert.equal(onlyFirstNote([folder("app"), file], "Fake narrow"), null);
  assert.equal(onlyFirstNote([], "Fake narrow"), null);
});
