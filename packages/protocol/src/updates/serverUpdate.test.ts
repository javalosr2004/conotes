import assert from "node:assert/strict";
import { test } from "node:test";
import { testExamples } from "../testing/examples";
import {
  isNewerRelease,
  npmReleaseSchema,
  ownerUpdateSchema,
  updateRequestSchema,
} from "./serverUpdate";

testExamples("owner update", ownerUpdateSchema, {
  accepts: [
    null,
    { state: "current", running: "0.2.0" },
    { state: "unknown", running: "0.2.0" },
    { state: "available", running: "0.2.0", latest: "0.3.0" },
    { state: "failed", running: "0.2.0", latest: "0.3.0" },
  ],
  rejects: [
    { state: "available", running: "0.2.0" },
    { state: "current", running: "0.2.0", latest: "0.3.0" },
    { state: "current", running: "latest" },
    { state: "current", running: "0.3.0-beta.1" },
    { state: "newer", running: "0.2.0" },
  ],
});

testExamples("update request", updateRequestSchema, {
  accepts: [{ version: "1.0.0" }],
  rejects: [{}, { version: "../1.0.0" }, { version: "1.0" }],
});

const dist = {
  tarball: "https://registry.npmjs.org/conotes/-/conotes-0.3.0.tgz",
  integrity: "sha512-AbC+/0123==",
};

testExamples("npm release", npmReleaseSchema, {
  accepts: [
    { version: "0.3.0", dist },
    { version: "0.3.0", engines: { node: ">=22.13" }, dist, name: "conotes" },
  ],
  rejects: [
    { version: "0.3.0" },
    { version: "0.3.0", dist: { ...dist, integrity: "sha1-abc" } },
    { version: "0.3.0", dist: { ...dist, tarball: "file:///etc/passwd" } },
    { version: "0.3.0-rc.1", dist },
  ],
});

test("release versions compare by number, not as text", () => {
  assert.equal(isNewerRelease("0.10.0", "0.9.9"), true);
  assert.equal(isNewerRelease("1.0.0", "0.99.99"), true);
  assert.equal(isNewerRelease("0.3.0", "0.3.0"), false);
  assert.equal(isNewerRelease("0.2.9", "0.3.0"), false);
});
