import assert from "node:assert/strict";
import { test } from "node:test";
import { parseMarkdown } from "@conotes/core";
import { createEditor } from "../../createEditor";
import "../../testing/dom";

function mount(markdown: string, trusted: string[]) {
  const place = document.createElement("main");
  document.body.append(place);
  const allowed = new Set(trusted);
  const editor = createEditor(place, {
    doc: parseMarkdown(markdown).doc.toJSON(),
    version: 0,
    clientId: "tab-1",
    title: "Sketches",
    onSteps: () => undefined,
    watchFileUrl: (href, show) => {
      show(`/files/${href}`);
      return () => undefined;
    },
    remoteImages: {
      allowed: (host) => allowed.has(host),
      allow: (host) => allowed.add(host),
      frameUrl: (src) => `/remote-image#${encodeURIComponent(src)}`,
    },
  });
  return { place, editor, allowed };
}

function buttonNamed(place: HTMLElement, label: string): HTMLElement {
  const found = [...place.querySelectorAll("button")].find(
    (each) => each.textContent === label,
  );
  assert.ok(found, label);
  return found;
}

test("a remote image waits for consent and then loads in a walled-off frame", () => {
  const { place, editor } = mount(
    "![Station](https://example.com/a.png) and ![Map](https://example.com/b.png)\n\n![Bed](beds.svg)\n",
    [],
  );
  assert.equal(place.querySelectorAll("iframe").length, 0);
  assert.equal(
    place.querySelector(".image:not(.is-remote) img")?.getAttribute("src"),
    "/files/beds.svg",
  );
  assert.equal(
    place.querySelector(".remote-image-ask span")?.textContent,
    "Image from example.com",
  );
  buttonNamed(place, "Load").click();
  const frame = place.querySelector("iframe");
  assert.equal(frame?.getAttribute("sandbox"), "allow-scripts");
  assert.equal(
    frame.getAttribute("src"),
    "/remote-image#https%3A%2F%2Fexample.com%2Fa.png",
  );
  assert.equal(place.querySelectorAll("iframe").length, 1);
  editor.destroy();
});

test("always loading from a site loads its other images now and next time", () => {
  const first = mount(
    "![A](https://example.com/a.png) ![B](https://example.com/b.png)\n",
    [],
  );
  buttonNamed(first.place, "Always load from example.com").click();
  assert.equal(first.place.querySelectorAll("iframe").length, 2);
  assert.ok(first.allowed.has("example.com"));
  first.editor.destroy();
  const again = mount("![A](https://example.com/a.png)\n", ["example.com"]);
  assert.equal(again.place.querySelectorAll("iframe").length, 1);
  again.editor.destroy();
});
