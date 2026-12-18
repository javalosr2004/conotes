import assert from "node:assert/strict";
import { test } from "node:test";
import { manifestSchema, pluginFilesSchema, pluginLimit } from "./plugins";

function b64(text: string): string {
  return Buffer.from(text, "utf8").toString("base64");
}

function bundleOf(
  manifest: Record<string, unknown>,
  extra: { path: string; data: string }[] = [],
) {
  return [
    { path: "manifest.json", data: b64(JSON.stringify(manifest)) },
    { path: "main.js", data: b64("export default () => {};") },
    ...extra,
  ];
}

const validManifest = {
  id: "links",
  name: "Links",
  version: "1.0.0",
  apiVersion: 1,
};

test("manifest rejects newer apiVersion with a clear message and bad ids", () => {
  const newer = manifestSchema.safeParse({ ...validManifest, apiVersion: 2 });
  assert.equal(newer.success, false);
  assert.match(newer.error.issues[0]?.message ?? "", /API 1/);

  for (const id of ["", "Upper", "a_b", "a".repeat(65), "../escape"]) {
    assert.equal(
      manifestSchema.safeParse({ ...validManifest, id }).success,
      false,
    );
  }
});

test("plugin bundle rejects path tricks, duplicate paths, over 200 files, and over 5 MB", () => {
  for (const bad of [
    "../main.js",
    "/main.js",
    "a/./b.js",
    "a?b.js",
    "a#b.js",
    "a%20b.js",
    "a./b.js",
    " a.js",
  ]) {
    assert.equal(
      pluginFilesSchema.safeParse(
        bundleOf(validManifest, [{ path: bad, data: b64("x") }]),
      ).success,
      false,
      bad,
    );
  }

  assert.equal(
    pluginFilesSchema.safeParse(
      bundleOf(validManifest, [{ path: "main.js", data: b64("dup") }]),
    ).success,
    false,
  );

  const tooMany = Array.from({ length: 199 }, (_, index) => ({
    path: `f${String(index)}.js`,
    data: b64("x"),
  }));
  assert.equal(
    pluginFilesSchema.safeParse(bundleOf(validManifest, tooMany)).success,
    false,
  );

  const tooBig = Buffer.alloc(pluginLimit + 1, 65).toString("base64");
  assert.equal(
    pluginFilesSchema.safeParse(
      bundleOf(validManifest, [{ path: "big.bin", data: tooBig }]),
    ).success,
    false,
  );
});

test("plugin bundle requires declared main and styles files", () => {
  assert.equal(
    pluginFilesSchema.safeParse(
      bundleOf({ ...validManifest, styles: "styles.css" }),
    ).success,
    false,
  );
  const ok = pluginFilesSchema.safeParse(
    bundleOf({ ...validManifest, styles: "styles.css" }, [
      { path: "styles.css", data: b64("body {}") },
    ]),
  );
  assert.equal(ok.success, true);
});
