import assert from "node:assert/strict";
import { test } from "node:test";
import { readPage, writePage } from "./pageFile";

const nbsp = "\u00a0";

function rewritten(file: string): string {
  const page = readPage(file);
  return writePage(page, page.markdown.doc);
}

test("a line of only Unicode spaces is a paragraph with its own source", () => {
  const files = [
    `${nbsp}\n# h`,
    `${nbsp}\n***`,
    `# h\n${nbsp}\n`,
    `# h\n\n${nbsp}\n`,
    "\u3000\n# h",
    "\ufeff\n# h",
  ];
  for (const file of files) assert.equal(rewritten(file), file);
});
