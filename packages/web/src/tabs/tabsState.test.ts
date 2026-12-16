import assert from "node:assert/strict";
import { test } from "node:test";
import { closeTab, forgetTabs, noTabs, openTab } from "./tabsState";

test("opening a page adds a tab after the active one and activates it", () => {
  let tabs = openTab(noTabs, "a");
  tabs = openTab(tabs, "b");
  tabs = openTab(tabs, "a");
  tabs = openTab(tabs, "c");
  assert.deepEqual(tabs.open, ["a", "c", "b"]);
  assert.equal(tabs.active, "c");
  assert.deepEqual(tabs.recent, ["c", "a", "b"]);
});

test("opening the active page changes nothing", () => {
  const tabs = openTab(noTabs, "a");
  assert.equal(openTab(tabs, "a"), tabs);
});

test("closing the active tab activates its neighbor", () => {
  let tabs = ["a", "b", "c"].reduce(openTab, noTabs);
  tabs = closeTab(openTab(tabs, "b"), "b");
  assert.deepEqual(tabs.open, ["a", "c"]);
  assert.equal(tabs.active, "c");
  tabs = closeTab(tabs, "c");
  assert.equal(tabs.active, "a");
  tabs = closeTab(tabs, "a");
  assert.deepEqual(tabs, { open: [], active: null, recent: [] });
});

test("closing a background tab keeps the active one", () => {
  const tabs = closeTab(["a", "b"].reduce(openTab, noTabs), "a");
  assert.deepEqual([tabs.open, tabs.active], [["b"], "b"]);
});

test("pages that no longer exist lose their tabs", () => {
  const tabs = forgetTabs(
    ["a", "b", "c"].reduce(openTab, noTabs),
    (id) => id !== "c",
  );
  assert.deepEqual([tabs.open, tabs.active], [["a", "b"], "b"]);
});
