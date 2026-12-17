import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "@conotes/core";
import { createEditor } from "../createEditor";
import "../testing/dom";

test("a comment card opens in the page right after the block it is about", () => {
  const place = document.createElement("main");
  document.body.append(place);
  const editor = createEditor(place, {
    doc: parseMarkdown(
      "- First item\n- Second item\n\nAfter the list.\n",
    ).doc.toJSON(),
    version: 0,
    clientId: "tab-1",
    title: "List",
    onSteps: () => undefined,
  });
  editor.setThread("t1", { id: "t1", from: 4, to: 9 });
  const slot = document.createElement("div");
  editor.showCardIn({ threadId: "t1", element: slot });
  const prose = place.querySelector(".conotes-prose");
  assert.equal(slot.parentElement, prose);
  assert.equal(slot.previousElementSibling?.tagName, "UL");
  assert.equal(slot.nextElementSibling?.textContent, "After the list.");
  editor.setThread("t1", null);
  editor.showCardIn({ threadId: "t2", element: slot });
  assert.equal(
    slot.isConnected,
    true,
    "a thread still on its way keeps the card where the draft was",
  );
  editor.showCardIn(null);
  assert.equal(slot.isConnected, false);
  editor.destroy();
});
