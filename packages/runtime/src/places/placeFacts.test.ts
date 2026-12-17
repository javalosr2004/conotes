import assert from "node:assert/strict";
import { mkdir, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { temporaryFolder } from "../testing/runtimeHarness";
import { branchOf, labelOf, viewOf } from "./placeFacts";

async function checkout(head: string): Promise<string> {
  const folder = await realpath(await temporaryFolder("conotes-checkout-"));
  await mkdir(join(folder, ".git"));
  await writeFile(join(folder, ".git", "HEAD"), head);
  return folder;
}

test("a checkout shows its branch, read from .git/HEAD", async () => {
  assert.equal(
    await branchOf(await checkout("ref: refs/heads/main\n")),
    "main",
  );
  assert.equal(
    await branchOf(await checkout("ref: refs/heads/feature/chip\n")),
    "feature/chip",
  );
});

test("a detached checkout shows its short commit", async () => {
  const sha = "3d07f25aa1b2c3d4e5f60718293a4b5c6d7e8f90";
  assert.equal(await branchOf(await checkout(`${sha}\n`)), "3d07f25");
});

test("a worktree follows its .git file to its own HEAD", async () => {
  const main = await checkout("ref: refs/heads/main\n");
  const gitdir = join(main, ".git", "worktrees", "chip");
  await mkdir(gitdir, { recursive: true });
  await writeFile(join(gitdir, "HEAD"), "ref: refs/heads/chip\n");
  const tree = await realpath(await temporaryFolder("conotes-worktree-"));
  await writeFile(join(tree, ".git"), `gitdir: ${gitdir}\n`);
  assert.equal(await branchOf(tree), "chip");
});

test("a plain folder or a missing one has no branch", async () => {
  const plain = await temporaryFolder("conotes-plain-");
  assert.equal(await branchOf(plain), null);
  assert.equal(await branchOf(join(plain, "gone")), null);
});

test("a place is missing when it is gone or is not what it was", async () => {
  const folder = await checkout("ref: refs/heads/main\n");
  await writeFile(join(folder, "spec.md"), "# Spec\n");
  assert.deepEqual(await viewOf({ kind: "folder", path: folder }), {
    kind: "folder",
    path: folder,
    branch: "main",
    missing: false,
  });
  assert.equal(
    (await viewOf({ kind: "folder", path: join(folder, "spec.md") })).missing,
    true,
  );
  assert.equal(
    (await viewOf({ kind: "file", path: join(folder, "gone.md") })).missing,
    true,
  );
});

test("a label carries a name, never the path", () => {
  assert.deepEqual(
    labelOf({
      kind: "folder",
      path: "/Users/ana/code/app",
      branch: "main",
      missing: false,
    }),
    { kind: "folder", name: "app", branch: "main", missing: false },
  );
  assert.equal(
    labelOf({
      kind: "folder",
      path: "C:\\code\\app",
      branch: null,
      missing: false,
    }).name,
    "app",
  );
  assert.equal(
    labelOf({ kind: "folder", path: "/", branch: null, missing: false }).name,
    "Disk",
  );
});
