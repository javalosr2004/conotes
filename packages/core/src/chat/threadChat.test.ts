import assert from "node:assert/strict";
import { test } from "node:test";
import { closingText } from "./threadChat";

test("the closing text is the last thing the agent said", () => {
  const said = (text: string) => ({ kind: "text" as const, text });
  const shown = { kind: "shown" as const, path: "Plan.md" };
  assert.equal(
    closingText({ parts: [said("Looking."), shown, said("Yes")], draft: "." }),
    "Yes.",
  );
  assert.equal(
    closingText({ parts: [said("Looking."), shown], draft: "Ye" }),
    "Ye",
  );
  assert.equal(
    closingText({ parts: [said("Yes."), shown], draft: "" }),
    "Yes.",
  );
  assert.equal(closingText({ parts: [], draft: "" }), "");
});
