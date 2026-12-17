import assert from "node:assert/strict";
import { test } from "node:test";

const storage = new Map<string, string>();
const page = { hash: "", pathname: "/w/ws/Plan", search: "" };
Object.assign(globalThis, {
  window: {
    location: page,
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => void storage.set(key, value),
    },
    history: { state: null, replaceState: () => undefined },
  },
});

const { pickerFor, takePickerHint } = await import("./pickers");

const runtimeId = "6f1d2c3b-4a5e-4f60-9b8a-7c6d5e4f3a21";

function follow(picker: string): void {
  page.hash = `#computer=${runtimeId}&picker=${encodeURIComponent(picker)}`;
  takePickerHint();
}

test("a computer's picker is the first one this browser was given, and a link cannot replace it", () => {
  follow("http://127.0.0.1:4747");
  assert.equal(pickerFor(runtimeId, undefined), "http://127.0.0.1:4747");
  follow("http://localhost:8000");
  assert.equal(pickerFor(runtimeId, undefined), "http://127.0.0.1:4747");
  assert.equal(
    pickerFor(runtimeId, "http://127.0.0.1:4747/"),
    "http://127.0.0.1:4747",
  );
});

test("a new picker is used once the computer itself reports that address", () => {
  follow("http://127.0.0.1:4747");
  follow("http://127.0.0.1:5151");
  assert.equal(
    pickerFor(runtimeId, "http://127.0.0.1:4747/"),
    "http://127.0.0.1:4747",
  );
  assert.equal(
    pickerFor(runtimeId, "http://127.0.0.1:5151/"),
    "http://127.0.0.1:5151",
  );
});
