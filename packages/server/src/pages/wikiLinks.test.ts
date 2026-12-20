import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown, resolveWikiLink, serializeDoc } from "@conotes/core";
import { Transform } from "prosemirror-transform";
import { hrefTargets, pageLinkSpots, relinkSteps } from "./links";

const paths = ["Plan.md", "Work/Plan.md", "Work/Notes.md", "pics/chart.png"];

test("wikilinks resolve names, paths, fragments and case near the source", () => {
  assert.equal(resolveWikiLink("Work/Notes.md", "plan", paths), "Work/Plan.md");
  assert.equal(resolveWikiLink("Work/Notes.md", "/Plan", paths), "Plan.md");
  assert.equal(
    resolveWikiLink("Work/Notes.md", "Plan.md#Dates", paths),
    "Work/Plan.md",
  );
  assert.equal(
    resolveWikiLink("Notes.md", "work/plan#Dates", paths),
    "Work/Plan.md",
  );
  assert.equal(
    resolveWikiLink("Work/Notes.md", "#Dates", paths),
    "Work/Notes.md",
  );
  assert.equal(
    resolveWikiLink("Work/Notes.md", "chart.png", paths),
    "pics/chart.png",
  );
  assert.equal(resolveWikiLink("Work/Notes.md", "missing", paths), undefined);
  assert.equal(
    resolveWikiLink("Work/Notes.md", "../../Plan", paths),
    undefined,
  );
});

test("wikilinks and embeds contribute resolved targets and backlinks", () => {
  const doc = parseMarkdown(
    "See [[plan|the plan]], ![[Plan#Dates]] and ![[chart.png]].",
  ).doc;
  assert.deepEqual(hrefTargets(doc, "Work/Notes.md", paths), [
    "Work/Plan.md",
    "Work/Plan.md",
    "pics/chart.png",
  ]);
  assert.deepEqual(
    pageLinkSpots(doc, "Work/Notes.md", paths).map(({ target }) => target),
    ["Work/Plan.md", "Work/Plan.md"],
  );
});

test("rename preserves wiki aliases, fragments and image embed syntax", () => {
  const doc = parseMarkdown(
    "[[Plan]][[plan#Dates|the plan]] ![[chart.png]] ![[Plan|preview]] [[Plan#Dates]]",
  ).doc;
  const moved = (path: string): string | null =>
    path === "Work/Plan.md"
      ? "Work/Roadmap.md"
      : path === "pics/chart.png"
        ? "pics/graph.png"
        : null;
  const transform = new Transform(doc);
  for (const step of relinkSteps(
    doc,
    "Work/Notes.md",
    "Work/Notes.md",
    moved,
    (_, title) => title,
    paths,
  )) {
    transform.step(step);
  }
  assert.equal(
    serializeDoc(transform.doc).trim(),
    "[[Work/Roadmap]][[Work/Roadmap#Dates|the plan]] ![[pics/graph.png]] ![[Work/Roadmap|preview]] [[Work/Roadmap#Dates]]",
  );
  assert.deepEqual(
    hrefTargets(
      transform.doc,
      "Work/Notes.md",
      paths.map((path) => moved(path) ?? path),
    ),
    [
      "Work/Roadmap.md",
      "Work/Roadmap.md",
      "pics/graph.png",
      "Work/Roadmap.md",
      "Work/Roadmap.md",
    ],
  );
});

test("moving a source preserves the original wiki target when a nearer name changes", () => {
  const doc = parseMarkdown("[[Plan]]").doc;
  const transform = new Transform(doc);
  for (const step of relinkSteps(
    doc,
    "Work/Notes.md",
    "Notes.md",
    () => null,
    (_, title) => title,
    paths,
  )) {
    transform.step(step);
  }
  assert.match(serializeDoc(transform.doc), /\[\[Work\/Plan\|Plan\]\]/);
});

test("qualified wiki paths prefer the workspace root unless explicitly relative", () => {
  const files = ["Notes/Projects/Plan.md", "Projects/Plan.md"];
  const resolve = (name: string) =>
    resolveWikiLink("Notes/Daily.md", name, files);
  assert.equal(resolve("Projects/Plan"), files[1]);
  assert.equal(resolve("projects/PLAN.md#Dates"), files[1]);
  assert.equal(resolve("./Projects/Plan"), files[0]);
  assert.equal(resolve("../Projects/Plan"), files[1]);
  assert.equal(resolve("Plan"), files[0]);
  assert.equal(resolve("./Plan"), undefined);
});
