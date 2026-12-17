import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { readPage, writePage } from "./pageFile";
import { parseMarkdown } from "./parse.hot";
import { serializeDoc } from "./pageFile";
import {
  keepMentionIds,
  mentionHref,
  mentionIdOf,
  mentionMarkdown,
  mentionTarget,
  mentionsInDoc,
  mentionsInText,
  newMentionId,
  plainMentions,
} from "./mentions";
import type { MentionTarget } from "./mentions";

const targetArbitrary: fc.Arbitrary<MentionTarget> = fc
  .tuple(
    fc.constantFrom("person" as const, "agent" as const),
    fc.string({ minLength: 1, maxLength: 40 }),
  )
  .map(([kind, id]) => ({ kind, id }));

const labelArbitrary = fc
  .string({ minLength: 1, maxLength: 30 })
  .filter((label) => /^[^\s@]/.test(label) && label.trim() === label)
  .filter((label) => !/[\n\r]/.test(label));

test("a mention href keeps any target id and its own id", () => {
  fc.assert(
    fc.property(
      targetArbitrary,
      fc.option(fc.stringMatching(/^[A-Za-z0-9_-]{1,40}$/)),
      (target, id) => {
        const href = mentionHref(target, id);
        assert.deepEqual(mentionTarget(href), target);
        assert.equal(mentionIdOf(href), id);
      },
    ),
  );
});

test("a mention written into a page reads back with its target and label", () => {
  fc.assert(
    fc.property(
      targetArbitrary,
      labelArbitrary,
      fc.string({ maxLength: 20 }).filter((text) => !/[\n\r\\[\]]/.test(text)),
      (target, label, before) => {
        const line = `${before.trim()} ${mentionMarkdown(label, target)} done\n`;
        const doc = parseMarkdown(line).doc;
        const found = mentionsInDoc(doc);
        assert.equal(found.length, 1, line);
        assert.deepEqual(found[0]?.target, target);
        assert.equal(found[0].label, `@${label}`);
        const again = mentionsInDoc(parseMarkdown(serializeDoc(doc)).doc);
        assert.deepEqual(
          again.map((item) => item.target),
          [target],
        );
      },
    ),
  );
});

test("a page file with mentions writes back the same bytes", () => {
  const file = `---\nid: 7\n---\n\nHi [@Ada Lovelace](mention:person/ada) and [@Claude](mention:agent/claude).\n`;
  const page = readPage(file);
  assert.equal(writePage(page, page.markdown.doc), file);
  assert.deepEqual(
    mentionsInDoc(page.markdown.doc).map((item) => item.target),
    [
      { kind: "person", id: "ada" },
      { kind: "agent", id: "claude" },
    ],
  );
});

test("a mention in comment text reads back and shows as its label", () => {
  fc.assert(
    fc.property(targetArbitrary, labelArbitrary, (target, label) => {
      const body = `Look ${mentionMarkdown(label, target)} please`;
      const found = mentionsInText(body);
      assert.deepEqual(
        found.map((item) => [item.target, item.label]),
        [[target, `@${label}`]],
      );
      assert.equal(plainMentions(body), `Look @${label} please`);
    }),
  );
});

test("links that are not mentions are not mentions", () => {
  assert.equal(mentionTarget("https://example.com"), null);
  assert.equal(mentionTarget("mention:robot/x"), null);
  assert.equal(mentionTarget("mention:person/"), null);
  assert.deepEqual(mentionsInText("[Plan](Plan.md)"), []);
});

test("a mention id round trips through the page file and the editor marks", () => {
  const id = newMentionId();
  const file = `Hi [@Claude](${mentionHref({ kind: "agent", id: "claude" }, id)}) go\n`;
  const page = readPage(file);
  assert.equal(writePage(page, page.markdown.doc), file);
  assert.deepEqual(
    mentionsInDoc(page.markdown.doc).map((item) => item.id),
    [id],
  );
  assert.deepEqual(
    mentionsInText(file).map((item) => item.id),
    [id],
  );
});

function idsAfter(before: string, after: string): (string | null)[] {
  let count = 0;
  const kept = keepMentionIds(
    parseMarkdown(before).doc,
    parseMarkdown(after).doc,
    () => `new${String((count += 1))}`,
  );
  return mentionsInDoc(kept).map((item) => item.id);
}

test("a whole new page keeps the ids of mentions that were already there", () => {
  const claude = "[@Claude](mention:agent/claude#a1)";
  const bare = "[@Claude](mention:agent/claude)";
  assert.deepEqual(idsAfter(`${claude} go\n`, `${claude} went\n`), ["a1"]);
  assert.deepEqual(idsAfter(`${claude} go\n`, `${bare} went\n`), ["a1"]);
  assert.deepEqual(
    idsAfter(`${claude} go\n`, `${bare} went\n\n${bare} too\n`),
    ["a1", "new1"],
  );
  assert.deepEqual(idsAfter(`${bare} old\n`, `${bare} old\n`), [null]);
  assert.deepEqual(idsAfter(`${bare} old\n`, `${bare} old\n\n${bare} new\n`), [
    null,
    "new1",
  ]);
  assert.deepEqual(idsAfter("", "Ask [@Ada](mention:person/ada)\n"), ["new1"]);
});
