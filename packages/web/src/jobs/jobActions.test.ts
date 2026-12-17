import assert from "node:assert/strict";
import { test } from "node:test";
import { jobActions } from "./jobActions";

const job = { paused: false, webhookPath: "/hooks/w/j/t" };

test("an editor can do everything to their job", () => {
  assert.deepEqual(jobActions(job, true), {
    primary: "runNow",
    menu: ["edit", "pause", "webhookOff", "delete"],
    renew: true,
  });
  assert.deepEqual(jobActions({ paused: true, webhookPath: null }, true), {
    primary: "resume",
    menu: ["edit", "runNow", "webhookOn", "delete"],
    renew: true,
  });
});

test("an owner who is no longer an editor can only pause or stop their job", () => {
  assert.deepEqual(jobActions(job, false), {
    primary: "pause",
    menu: ["webhookOff", "delete"],
    renew: false,
  });
  assert.deepEqual(jobActions({ paused: true, webhookPath: null }, false), {
    primary: null,
    menu: ["delete"],
    renew: false,
  });
});
