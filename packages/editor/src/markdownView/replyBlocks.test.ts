import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import {
  closeOpenSyntax,
  lastBlock,
  noBlocks,
  splitReply,
} from "./replyBlocks";

function blocksOf(text: string): string[] {
  const split = splitReply(text, noBlocks);
  const last = lastBlock(split).trimEnd();
  return last === "" ? [...split.done] : [...split.done, last];
}

test("a reply splits at blank lines into top-level blocks", () => {
  assert.deepEqual(blocksOf("# Plan\n\nFirst para\nstill first\n\n- a\n- b"), [
    "# Plan",
    "First para\nstill first",
    "- a\n- b",
  ]);
});

test("blank lines inside a fence or before an indented line keep one block", () => {
  const text =
    "```js\nconst a = 1;\n\nconst b = 2;\n```\n\n- item\n\n  more of the item\n\nEnd";
  assert.deepEqual(blocksOf(text), [
    "```js\nconst a = 1;\n\nconst b = 2;\n```",
    "- item\n\n  more of the item",
    "End",
  ]);
});

test("streaming a reply in any chunks gives the same blocks as splitting it whole", () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.constantFrom("Hello", " world", "\n", "\n\n", "```", "- ", "  x"),
        { maxLength: 40 },
      ),
      (chunks) => {
        let split = noBlocks;
        let text = "";
        for (const chunk of chunks) {
          text += chunk;
          split = splitReply(text, split);
        }
        const whole = splitReply(text, noBlocks);
        assert.deepEqual(split.done, whole.done);
        assert.equal(split.lastStart, whole.lastStart);
      },
    ),
  );
});

test("finished blocks keep their identity while only the last one grows", () => {
  const first = splitReply("One\n\nTw", noBlocks);
  const second = splitReply("One\n\nTwo is longer", first);
  assert.equal(second.done[0], first.done[0]);
  assert.equal(lastBlock(second), "Two is longer");
});

test("open syntax at the streaming edge is closed", () => {
  assert.equal(closeOpenSyntax("```ts\nconst a"), "```ts\nconst a\n```");
  assert.equal(closeOpenSyntax("Some **bold"), "Some **bold**");
  assert.equal(closeOpenSyntax("An *aside"), "An *aside*");
  assert.equal(closeOpenSyntax("Run `pnpm"), "Run `pnpm`");
  assert.equal(closeOpenSyntax("~~old"), "~~old~~");
  assert.equal(
    closeOpenSyntax("See [docs](https://example.com/a"),
    "See [docs](https://example.com/a)",
  );
  assert.equal(closeOpenSyntax("* one\n* two"), "* one\n* two");
  assert.equal(closeOpenSyntax("Done **"), "Done ");
  assert.equal(closeOpenSyntax("Plain text"), "Plain text");
});
