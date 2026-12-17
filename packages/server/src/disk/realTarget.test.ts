import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { swapForLink, whileSwapping } from "@conotes/disk";
import { makeWorkspace } from "../testing/workspaceFolder";
import { putFile, readTarget, realTarget, writableFile } from "./realTarget";

const links = { skip: process.platform === "win32" };

async function workspaceBesideSecrets() {
  const folder = await makeWorkspace({ "keys/id.md": "inside\n" });
  const secrets = await realpath(await mkdtemp(join(tmpdir(), "conotes-ssh-")));
  after(() => rm(secrets, { recursive: true, force: true }));
  await writeFile(join(secrets, "id.md"), "PRIVATE KEY\n");
  const untouched = async () => {
    assert.deepEqual(await readdir(secrets), ["id.md"]);
    assert.equal(
      await readFile(join(secrets, "id.md"), "utf8"),
      "PRIVATE KEY\n",
    );
  };
  return { folder, secrets, keys: join(folder, "keys"), untouched };
}

test("a checked target is read, written, made under new folders and removed", async () => {
  const { folder } = await workspaceBesideSecrets();
  const kept = await writableFile(folder, "keys/id.md");
  assert.equal(await readTarget(kept), "inside\n");
  let replacing = 0;
  await putFile(kept, "changed\n", () => {
    replacing += 1;
  });
  assert.equal(replacing, 1);
  assert.equal(await readFile(join(folder, "keys/id.md"), "utf8"), "changed\n");
  const fresh = await writableFile(folder, "new/deeper/Plan.md");
  assert.equal(await readTarget(fresh), null);
  await putFile(fresh, "plan\n");
  assert.equal(
    await readFile(join(folder, "new/deeper/Plan.md"), "utf8"),
    "plan\n",
  );
  await putFile(fresh, null);
  await putFile(fresh, null);
  assert.deepEqual(await readdir(join(folder, "new/deeper")), []);
});

test(
  "a server write, read or delete whose folder became a link after the check is refused",
  links,
  async () => {
    const { folder, secrets, keys, untouched } = await workspaceBesideSecrets();
    const kept = await writableFile(folder, "keys/id.md");
    const fresh = await writableFile(folder, "keys/authorized_keys");
    const deeper = await writableFile(folder, "keys/new/Plan.md");
    await swapForLink(keys, secrets);
    await assert.rejects(readTarget(kept), /changed/);
    await assert.rejects(putFile(kept, "forged\n"), /changed/);
    await assert.rejects(putFile(fresh, "forged\n"), /changed/);
    await assert.rejects(putFile(deeper, "forged\n"), /changed/);
    await assert.rejects(putFile(kept, null), /changed/);
    await untouched();
  },
);

test(
  "server writes and deletes racing a folder swap never land outside the workspace",
  links,
  async () => {
    const { folder, secrets, keys, untouched } = await workspaceBesideSecrets();
    await whileSwapping(keys, secrets, async () => {
      const target = await realTarget(folder, "keys/new/Plan.md");
      if (target.kind !== "file") return;
      await putFile(target, "forged\n").catch(() => undefined);
      await putFile(target, null).catch(() => undefined);
      const kept = await realTarget(folder, "keys/id.md");
      if (kept.kind === "file") await putFile(kept, null);
    });
    await untouched();
  },
);
