import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "@conotes/core";
import { createEditor } from "../../createEditor";
import "../../testing/dom";

test("a workspace picture or artifact reloads when its file changes, and stops listening once gone", () => {
  const versions = new Map([["beds.svg", "1"]]);
  const listeners = new Set<() => void>();
  const place = document.createElement("main");
  document.body.append(place);
  const editor = createEditor(place, {
    doc: parseMarkdown(
      "![Beds](beds.svg)\n\n![Rainfall](rainfall.html)\n",
    ).doc.toJSON(),
    version: 0,
    clientId: "tab-1",
    title: "Garden",
    onSteps: () => undefined,
    watchFileUrl: (href, show) => {
      const refresh = (): void => {
        const version = versions.get(href);
        show(
          version === undefined
            ? `/files/${href}`
            : `/files/${href}?v=${version}`,
        );
      };
      refresh();
      listeners.add(refresh);
      return () => listeners.delete(refresh);
    },
  });
  const image = (): string | null | undefined =>
    place.querySelector(".image img")?.getAttribute("src");
  const frame = (): string | null | undefined =>
    place.querySelector("iframe.artifact-frame")?.getAttribute("src");
  assert.equal(image(), "/files/beds.svg?v=1");
  assert.equal(frame(), "/files/rainfall.html?embed");
  versions.set("beds.svg", "2");
  versions.set("rainfall.html", "7");
  for (const refresh of listeners) refresh();
  assert.equal(image(), "/files/beds.svg?v=2");
  assert.equal(frame(), "/files/rainfall.html?v=7&embed");
  assert.equal(place.querySelectorAll(".image img").length, 1);
  editor.destroy();
  assert.equal(listeners.size, 0);
});
