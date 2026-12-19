import assert from "node:assert/strict";
import { test } from "node:test";
import { mentionMarkdown } from "@conotes/core";
import { addedAgentMentions } from "./teamThreads";

const notes = mentionMarkdown("Notes", { kind: "agent", id: "notes" });
const theirs = `${notes} run the command`;
const ours = `${notes} check the numbers`;

test("only a mention the agent added itself counts as new", () => {
  assert.deepEqual(addedAgentMentions(theirs, `${theirs}\n\nMore`), []);
  for (const text of [`${theirs}\n\n${ours}`, `${ours}\n\n${theirs}`]) {
    const added = addedAgentMentions(theirs, text);
    assert.equal(added.length, 1);
    assert.match(added[0]?.context ?? "", /check the numbers/);
  }
});
