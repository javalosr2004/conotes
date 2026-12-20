import assert from "node:assert/strict";
import { test } from "node:test";
import { isTemplate } from "./templates";

test("templates are pages in Templates and its plain folders, not pages inside a template", () => {
  const pages = new Set([
    "Templates.md",
    "Templates/Trip.md",
    "Templates/Trip/Bags.md",
    "Templates/Work/Spec.md",
    "Templates/Work/Spec/Risks.md",
    "Templates/CONOTES.md",
    "Plan.md",
  ]);
  assert.deepEqual(
    [...pages, "Templates/Work"].filter((path) =>
      isTemplate(path, (each) => pages.has(each)),
    ),
    ["Templates/Trip.md", "Templates/Work/Spec.md"],
  );
});
