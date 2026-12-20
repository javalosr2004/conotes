import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "@conotes/core";
import type { Replace } from "../renderers/replaceText";
import { createRenderers } from "../renderers/renderers";
import { createEditor } from "../createEditor";
import "../testing/dom";
import { eventually } from "../testing/eventually";
import { findMatches } from "./findMatches";
import type { MatchRequest } from "./findMatches";
import { createInlineMatchers } from "./matchers";
import type { InlineMatcher } from "./matchers";

const due = /due:(\d{4}-\d\d-\d\d)/;

function page(
  markdown: string,
  options: {
    readOnly?: boolean;
    matcher?: Partial<InlineMatcher>;
    run?: (request: MatchRequest) => Promise<ReturnType<typeof findMatches>>;
  } = {},
) {
  const asked: string[][] = [];
  const failures: string[] = [];
  const replaces = new Map<string, Replace | null>();
  const inline = createInlineMatchers((request) => {
    asked.push([...request.texts]);
    return (options.run ?? ((it) => Promise.resolve(findMatches(it))))(request);
  });
  const remove = inline.add(
    {
      name: "Due date",
      pattern: due,
      draw(match, replace, doc) {
        replaces.set(match[0] ?? "", replace);
        const button = doc.createElement("button");
        button.textContent = match[1] ?? "";
        button.addEventListener("click", () => replace?.("due:2030-01-01"));
        return button;
      },
      ...options.matcher,
    },
    (error) => failures.push(String(error)),
  );
  const place = document.body.appendChild(document.createElement("main"));
  const editor = createEditor(place, {
    doc: parseMarkdown(markdown).doc.toJSON(),
    title: "",
    clientId: "me",
    version: 0,
    onSteps: () => undefined,
    renderers: { ...createRenderers(), inline },
    readOnly: options.readOnly ?? false,
  });
  const chips = () =>
    [...place.querySelectorAll(".inline-match")].map(
      (chip) => chip.textContent,
    );
  const type = (at: number, text: string, to = at) => {
    editor.receiveSteps(
      [
        {
          stepType: "replace",
          from: at,
          to,
          ...(text === ""
            ? {}
            : { slice: { content: [{ type: "text", text }] } }),
        },
      ],
      "ben",
    );
  };
  return { editor, place, chips, asked, failures, replaces, remove, type };
}

const drawn = (chips: () => unknown[], count: number) =>
  eventually(() => (chips().length === count ? true : null));

test("matches draw in text but not in code, code blocks or links, and the file keeps its text", async () => {
  const markdown =
    "# Plan due:2026-10-01\n\nA **bold due:2026-10-02** word, `due:2026-10-03`, [due:2026-10-04](Plan.md).\n\n```\ndue:2026-10-05\n```\n";
  const { editor, chips, place } = page(markdown);
  await drawn(chips, 2);
  assert.deepEqual(chips(), ["2026-10-01", "2026-10-02"]);
  assert.equal(editor.markdown(), markdown);
  assert.equal(
    place.querySelector("strong .inline-match")?.textContent,
    "2026-10-02",
  );
  editor.destroy();
});

test("only changed paragraphs are matched, and chips elsewhere keep their element", async () => {
  const lines = Array.from(
    { length: 200 },
    (_, at) => `Line ${String(at)} due:2026-10-01`,
  );
  const { editor, chips, place, asked, type } = page(lines.join("\n\n"));
  await drawn(chips, 200);
  const before = [...place.querySelectorAll(".inline-match")];
  asked.length = 0;
  type(1, "Hi ");
  await eventually(() => (asked.length > 0 ? true : null));
  assert.deepEqual(asked, [["Hi Line 0 due:2026-10-01"]]);
  assert.deepEqual([...place.querySelectorAll(".inline-match")], before);
  editor.destroy();
});

test("editing inside a match drops its chip at once, and a new match draws", async () => {
  const { editor, chips, type } = page("Ship due:2026-10-01 ok\n");
  await drawn(chips, 1);
  type(10, "x");
  assert.deepEqual(chips(), []);
  type(10, "", 11);
  await drawn(chips, 1);
  editor.destroy();
});

test("a chip replaces its own text and a stale one is refused", async () => {
  const { editor, chips, place, replaces, type } = page(
    "Ship **due:2026-10-01** ok\n",
  );
  await drawn(chips, 1);
  const stale = replaces.get("due:2026-10-01");
  place.querySelector<HTMLElement>(".inline-match button")?.click();
  assert.equal(editor.markdown(), "Ship **due:2030-01-01** ok\n");
  assert.equal(stale?.("due:1999-01-01"), false);
  await drawn(chips, 1);
  assert.equal(replaces.get("due:2030-01-01")?.("two\n lines"), true);
  assert.equal(editor.markdown(), "Ship **two lines** ok\n");
  type(1, "Oh ");
  assert.equal(editor.markdown(), "Oh Ship **two lines** ok\n");
  editor.destroy();
});

test("a chip follows edits before it and replaces the right text", async () => {
  const { editor, chips, replaces, type } = page(
    "One\n\ndue:2026-10-01 and due:2026-10-02\n",
  );
  await drawn(chips, 2);
  type(1, "Number ");
  assert.equal(replaces.get("due:2026-10-02")?.("done"), true);
  assert.equal(editor.markdown(), "Number One\n\ndue:2026-10-01 and done\n");
  editor.destroy();
});

test("a read-only page draws chips that cannot replace", async () => {
  const { editor, chips, replaces } = page("due:2026-10-01\n", {
    readOnly: true,
  });
  await drawn(chips, 1);
  assert.equal(replaces.get("due:2026-10-01"), null);
  editor.destroy();
});

test("the plain text shows while the cursor is in or beside a match", async () => {
  const { editor, chips, place } = page(
    "due:2026-10-01 ok\n\ndue:2026-10-02\n",
  );
  await drawn(chips, 2);
  editor.focus();
  await drawn(chips, 1);
  assert.deepEqual(chips(), ["2026-10-02"]);
  assert.match(place.querySelector("p")?.textContent ?? "", /^due:2026-10-01/);
  const prose = place.querySelector<HTMLElement>(".conotes-prose");
  prose?.blur();
  await drawn(chips, 2);
  editor.destroy();
});

test("a throwing, slow or unmatchable pattern turns itself off and leaves the text", async () => {
  const throwing = page("due:2026-10-01\n", {
    matcher: {
      draw() {
        throw new Error("boom");
      },
    },
  });
  await eventually(() => (throwing.failures.length > 0 ? true : null));
  assert.deepEqual(throwing.failures, ["Error: boom"]);
  assert.deepEqual(throwing.chips(), []);
  assert.equal(throwing.editor.markdown(), "due:2026-10-01\n");
  throwing.editor.destroy();

  const lines = Array.from(
    { length: 12 },
    (_, at) => `due:2026-10-${String(at + 10)}`,
  );
  let draws = 0;
  const slow = page(lines.join("\n\n"), {
    matcher: {
      draw(_match, _replace, doc) {
        draws += 1;
        const until = performance.now() + 110;
        while (performance.now() < until);
        return doc.createElement("i");
      },
    },
  });
  await eventually(() => (slow.failures.length > 0 ? true : null));
  assert.deepEqual(slow.failures, ["Error: Drawing took too long"]);
  assert.ok(draws < 8, String(draws));
  slow.editor.destroy();

  const stuck = page("due:2026-10-01\n", {
    run: () => Promise.reject(new Error("Matching took too long")),
  });
  await eventually(() => (stuck.failures.length > 0 ? true : null));
  assert.deepEqual(stuck.chips(), []);
  stuck.editor.destroy();
});

test("many quick chips take turns and do not turn their plugin off, though they need over half a second", async () => {
  const lines = Array.from({ length: 700 }, () => "x due:2026-10-01");
  let longest = 0;
  let burst = 0;
  const { editor, place, failures } = page(lines.join("\n\n"), {
    matcher: {
      draw(_match, _replace, doc) {
        if (burst === 0) setTimeout(() => (burst = 0), 0);
        burst += 1;
        longest = Math.max(longest, burst);
        const until = performance.now() + 1;
        while (performance.now() < until);
        return doc.createElement("i");
      },
    },
  });
  await eventually(() =>
    place.querySelectorAll(".inline-match i").length === 700 ? true : null,
  );
  assert.deepEqual(failures, []);
  assert.ok(longest <= 101, String(longest));
  editor.destroy();
});

test("a page draws at most 1000 chips and removing the pattern removes them", async () => {
  const lines = Array.from({ length: 1100 }, () => "x due:2026-10-01");
  const { editor, chips, remove } = page(lines.join("\n\n"));
  await drawn(chips, 1000);
  remove();
  assert.deepEqual(chips(), []);
  editor.destroy();
});
