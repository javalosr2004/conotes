import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { schema } from "../schema/schema";
import { diffBlocks } from "./diff.hot";
import { mergeBlocks } from "./merge.hot";
import type { MergeChunk } from "./merge.hot";
import { mergeDoc } from "./mergeDoc";

const same = (a: string, b: string): boolean => a === b;
const blocks = fc.array(fc.constantFrom("a", "b", "c", "d", "e"), {
  maxLength: 12,
});

const edited = (base: readonly string[]): fc.Arbitrary<string[]> =>
  fc
    .array(
      fc.oneof(
        fc.constant<"keep">("keep"),
        fc.constant<"drop">("drop"),
        fc.constantFrom("x", "y", "z").map((block) => ({ insert: block })),
      ),
      { minLength: base.length, maxLength: base.length + 3 },
    )
    .map((ops) => {
      const out: string[] = [];
      ops.forEach((op, index) => {
        const block = base[index];
        if (op === "keep") {
          if (block !== undefined) out.push(block);
        } else if (op !== "drop") {
          out.push(op.insert);
          if (block !== undefined) out.push(block);
        }
      });
      return out;
    });

const triple = blocks.chain((base) =>
  fc.tuple(fc.constant(base), edited(base), edited(base)),
);

function flatten(chunks: MergeChunk<string>[]): string[] | null {
  const out: string[] = [];
  for (const chunk of chunks) {
    if (chunk.kind === "conflict") return null;
    out.push(...chunk.blocks);
  }
  return out;
}

function applyHunks(base: string[], other: string[]): string[] {
  const out: string[] = [];
  let at = 0;
  for (const hunk of diffBlocks(base, other, same)) {
    out.push(
      ...base.slice(at, hunk.baseFrom),
      ...other.slice(hunk.otherFrom, hunk.otherTo),
    );
    at = hunk.baseTo;
  }
  return [...out, ...base.slice(at)];
}

test("applying a diff to its base gives the other side", () => {
  fc.assert(
    fc.property(blocks, blocks, (base, other) => {
      assert.deepEqual(applyHunks(base, other), other);
    }),
  );
});

function longestCommon(base: string[], other: string[]): number {
  const table = base.map(() => other.map(() => 0));
  const at = (row: number, column: number): number => table[row]?.[column] ?? 0;
  for (let row = base.length - 1; row >= 0; row -= 1) {
    for (let column = other.length - 1; column >= 0; column -= 1) {
      const value =
        base[row] === other[column]
          ? at(row + 1, column + 1) + 1
          : Math.max(at(row + 1, column), at(row, column + 1));
      const line = table[row];
      if (line !== undefined) line[column] = value;
    }
  }
  return at(0, 0);
}

test("a diff changes as few blocks as possible", () => {
  fc.assert(
    fc.property(blocks, blocks, (base, other) => {
      const changed = diffBlocks(base, other, same).reduce(
        (sum, hunk) => sum + hunk.baseTo - hunk.baseFrom,
        0,
      );
      assert.equal(base.length - changed, longestCommon(base, other));
    }),
  );
});

test("a diff keeps the longest run of shared blocks", () => {
  assert.deepEqual(
    diffBlocks(["a", "b", "c", "d"], ["a", "c", "d", "e"], same),
    [
      { baseFrom: 1, baseTo: 2, otherFrom: 1, otherTo: 1 },
      { baseFrom: 4, baseTo: 4, otherFrom: 3, otherTo: 4 },
    ],
  );
});

test("a side that did not change takes the other side", () => {
  fc.assert(
    fc.property(triple, ([base, ours, theirs]) => {
      assert.deepEqual(flatten(mergeBlocks(base, base, theirs, same)), theirs);
      assert.deepEqual(flatten(mergeBlocks(base, ours, base, same)), ours);
    }),
  );
});

test("the same change on both sides applies once", () => {
  fc.assert(
    fc.property(triple, ([base, ours]) => {
      assert.deepEqual(flatten(mergeBlocks(base, ours, ours, same)), ours);
    }),
  );
});

test("swapping sides swaps ours and theirs and changes nothing else", () => {
  fc.assert(
    fc.property(triple, ([base, ours, theirs]) => {
      const swapped = mergeBlocks(base, theirs, ours, same).map((chunk) =>
        chunk.kind === "clean"
          ? chunk
          : { ...chunk, ours: chunk.theirs, theirs: chunk.ours },
      );
      assert.deepEqual(swapped, mergeBlocks(base, ours, theirs, same));
    }),
  );
});

test("a conflict only appears where both sides changed the same blocks differently", () => {
  fc.assert(
    fc.property(triple, ([base, ours, theirs]) => {
      for (const chunk of mergeBlocks(base, ours, theirs, same)) {
        if (chunk.kind === "clean") continue;
        assert.notDeepEqual(chunk.ours, chunk.theirs);
        assert.notDeepEqual(chunk.ours, chunk.base);
        assert.notDeepEqual(chunk.theirs, chunk.base);
      }
    }),
  );
});

test("changes to different blocks both apply", () => {
  const base = ["a", "b", "c", "d"];
  assert.deepEqual(
    flatten(
      mergeBlocks(base, ["A", "b", "c", "d"], ["a", "b", "c", "D"], same),
    ),
    ["A", "b", "c", "D"],
  );
  assert.deepEqual(
    flatten(
      mergeBlocks(
        base,
        ["a", "x", "b", "c", "d"],
        ["a", "b", "c", "d", "y"],
        same,
      ),
    ),
    ["a", "x", "b", "c", "d", "y"],
  );
});

test("disjoint edits always merge cleanly into both changes", () => {
  fc.assert(
    fc.property(blocks, fc.nat(), fc.nat(), (base, first, second) => {
      fc.pre(base.length >= 3);
      const a = first % base.length;
      const b = second % base.length;
      fc.pre(Math.abs(a - b) >= 2);
      const ours = base.map((block, index) => (index === a ? "X" : block));
      const theirs = base.map((block, index) => (index === b ? "Y" : block));
      const expected = base.map((block, index) =>
        index === a ? "X" : index === b ? "Y" : block,
      );
      assert.deepEqual(
        flatten(mergeBlocks(base, ours, theirs, same)),
        expected,
      );
    }),
  );
});

test("different changes to one block keep both and report the conflict", () => {
  assert.deepEqual(
    mergeBlocks(["a", "b", "c"], ["a", "B1", "c"], ["a", "B2", "c"], same),
    [
      { kind: "clean", blocks: ["a"] },
      { kind: "conflict", base: ["b"], ours: ["B1"], theirs: ["B2"] },
      { kind: "clean", blocks: ["c"] },
    ],
  );
  const paragraph = (text: string) =>
    schema.nodes.paragraph.create(null, schema.text(text));
  const doc = (...texts: string[]) =>
    schema.topNodeType.create(null, texts.map(paragraph));
  const merged = mergeDoc(
    doc("a", "b", "c"),
    doc("a", "ours", "c"),
    doc("a", "theirs", "c"),
  );
  assert.equal(
    merged.doc.toString(),
    'doc(paragraph("a"), paragraph("ours"), paragraph("theirs"), paragraph("c"))',
  );
  assert.deepEqual(merged.conflicts, [{ from: 1, ours: 1, theirs: 1 }]);
  assert.equal(mergeDoc(doc("a"), doc("a", "b"), doc("a")).doc.childCount, 2);
});
