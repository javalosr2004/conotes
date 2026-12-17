import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  makeCheckedFolders,
  readCheckedText,
  removeCheckedFile,
  replaceCheckedFile,
  writeCheckedFile,
} from "./checkedFile";
import { swapForLink, whileSwapping } from "./testing/linkSwap";

const links = { skip: process.platform === "win32" };

async function rootBesideSecrets() {
  const home = await realpath(await mkdtemp(join(tmpdir(), "conotes-disk-")));
  after(() => rm(home, { recursive: true, force: true }));
  const root = join(home, "root");
  const secrets = join(home, "secrets");
  await mkdir(join(root, "keys"), { recursive: true });
  await mkdir(secrets);
  await writeFile(join(root, "keys", "id"), "inside\n");
  await writeFile(join(secrets, "id"), "PRIVATE KEY\n");
  const untouched = async () => {
    assert.deepEqual((await readdir(secrets)).sort(), ["id"]);
    assert.equal(await readFile(join(secrets, "id"), "utf8"), "PRIVATE KEY\n");
  };
  return { root, secrets, keys: join(root, "keys"), untouched };
}

const refused = /changed while it was opened/;

test("checked reads, writes, replaces, removes and new folders work on real paths", async () => {
  const { root, keys } = await rootBesideSecrets();
  assert.equal(await readCheckedText(join(keys, "id")), "inside\n");
  await writeCheckedFile(join(keys, "id"), "written\n");
  assert.equal(await readFile(join(keys, "id"), "utf8"), "written\n");
  let replacing = 0;
  await replaceCheckedFile(join(keys, "id"), "replaced\n", () => {
    replacing += 1;
  });
  assert.equal(replacing, 1);
  assert.equal(await readFile(join(keys, "id"), "utf8"), "replaced\n");
  assert.deepEqual(await readdir(keys), ["id"]);
  await makeCheckedFolders(root, join(root, "a", "b", "c"));
  await makeCheckedFolders(root, join(root, "a", "b", "c"));
  await replaceCheckedFile(join(root, "a", "b", "c", "new.md"), "new\n");
  assert.equal(await readFile(join(root, "a/b/c/new.md"), "utf8"), "new\n");
  await removeCheckedFile(join(keys, "id"));
  await removeCheckedFile(join(keys, "id"));
  await removeCheckedFile(join(root, "missing", "id"));
  assert.deepEqual(await readdir(keys), []);
  await assert.rejects(makeCheckedFolders(keys, root), /outside/);
});

test(
  "a replacement is staged in the scratch folder when it is usable, else beside the file",
  links,
  async () => {
    const { root, keys, secrets } = await rootBesideSecrets();
    const scratch = join(root, ".conotes", "tmp");
    await mkdir(scratch, { recursive: true });
    const staged: string[][] = [];
    const look = (folder: string) => () => {
      staged.push(readdirSync(folder).filter((name) => name.endsWith(".tmp")));
    };
    const key = join(keys, "id");
    await replaceCheckedFile(key, "a\n", look(scratch), scratch);
    await replaceCheckedFile(key, "b\n", look(keys));
    await rm(scratch, { recursive: true });
    await symlink(secrets, scratch);
    await replaceCheckedFile(key, "c\n", look(keys), scratch);
    assert.deepEqual(
      staged.map((names) => names.length),
      [1, 1, 1],
    );
    assert.deepEqual(await readdir(keys), ["id"]);
    assert.deepEqual(await readdir(secrets), ["id"]);
    assert.equal(await readFile(key, "utf8"), "c\n");
  },
);

test(
  "a folder swapped for a link after the check is never read, written, removed or built through",
  links,
  async () => {
    const { root, secrets, keys, untouched } = await rootBesideSecrets();
    await swapForLink(keys, secrets);
    await assert.rejects(readCheckedText(join(keys, "id")), refused);
    await assert.rejects(writeCheckedFile(join(keys, "id"), "x"), refused);
    await assert.rejects(writeCheckedFile(join(keys, "new"), "x"), refused);
    await assert.rejects(replaceCheckedFile(join(keys, "id"), "x"), refused);
    await assert.rejects(removeCheckedFile(join(keys, "id")), refused);
    await assert.rejects(
      makeCheckedFolders(root, join(keys, "deeper", "deepest")),
      refused,
    );
    await untouched();
  },
);

test(
  "a file swapped for a link is never followed; replacing or removing it acts on the link",
  links,
  async () => {
    const { keys, secrets, untouched } = await rootBesideSecrets();
    const key = join(keys, "id");
    await rename(key, `${key}-aside`);
    await symlink(join(secrets, "id"), key);
    await assert.rejects(readCheckedText(key), refused);
    await assert.rejects(writeCheckedFile(key, "x"), refused);
    await replaceCheckedFile(key, "replaced\n");
    assert.equal(await readFile(key, "utf8"), "replaced\n");
    await rm(key);
    await symlink(join(secrets, "id"), key);
    await removeCheckedFile(key);
    await untouched();
  },
);

test(
  "checked file work racing a folder swap never lands outside the root",
  links,
  async () => {
    const { root, secrets, keys, untouched } = await rootBesideSecrets();
    const leaks: string[] = [];
    await whileSwapping(keys, secrets, async () => {
      const read = await readCheckedText(join(keys, "id")).catch(() => "");
      if (read.includes("PRIVATE")) leaks.push("read");
      await writeCheckedFile(join(keys, "id"), "w").catch(() => undefined);
      await writeCheckedFile(join(keys, "made"), "w").catch(() => undefined);
      await replaceCheckedFile(join(keys, "id"), "r").catch(() => undefined);
      await removeCheckedFile(join(keys, "made")).catch(() => undefined);
      await makeCheckedFolders(root, join(keys, "deeper")).catch(
        () => undefined,
      );
      await rm(join(root, "keys", "deeper"), { recursive: true, force: true });
    });
    assert.deepEqual(leaks, []);
    await untouched();
  },
);
