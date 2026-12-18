import assert from "node:assert/strict";
import { test } from "node:test";

const storage = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  },
});

const { rememberOpen, startsOpen } = await import("./openComputers");

test("a computer starts open when it is the only one or online, until the person chooses", () => {
  const on = { id: "on", online: true };
  const off = { id: "off", online: false };
  assert.equal(startsOpen(off, true), true);
  assert.equal(startsOpen(off, false), false);
  assert.equal(startsOpen(on, false), true);
  rememberOpen("on", false);
  rememberOpen("off", true);
  assert.equal(startsOpen(on, true), false);
  assert.equal(startsOpen(off, false), true);
  storage.set("conotes:open-computers", "not json");
  assert.equal(startsOpen(on, false), true);
});
