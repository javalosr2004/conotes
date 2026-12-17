import assert from "node:assert/strict";
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { execFileSync } from "node:child_process";
import fs, {
  closeSync,
  constants,
  mkdirSync,
  openSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import {
  makeCheckedFolders,
  moveCheckedFile,
  readCheckedFile,
  readCheckedText,
  removeCheckedFile,
  replaceCheckedFile,
  writeCheckedFile,
} from "./checkedFile";
import { replaceCheckedFileIfUnchanged } from "./replaceIfUnchanged";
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

function scratchOf(root: string) {
  return { root, folder: join(root, ".conotes", "tmp") };
}

test("checked reads, writes, replaces, removes and new folders work on real paths", async () => {
  const { root, keys } = await rootBesideSecrets();
  assert.equal(await readCheckedText(join(keys, "id")), "inside\n");
  await writeCheckedFile(join(keys, "id"), "written\n");
  assert.equal(await readFile(join(keys, "id"), "utf8"), "written\n");
  let replacing = 0;
  await replaceCheckedFile(
    scratchOf(root),
    join(keys, "id"),
    "replaced\n",
    () => {
      replacing += 1;
    },
  );
  assert.equal(replacing, 1);
  assert.equal(await readFile(join(keys, "id"), "utf8"), "replaced\n");
  assert.deepEqual(await readdir(keys), ["id"]);
  assert.deepEqual(await readdir(join(root, ".conotes", "tmp")), []);
  await makeCheckedFolders(root, join(root, "a", "b", "c"));
  await makeCheckedFolders(root, join(root, "a", "b", "c"));
  await replaceCheckedFile(
    scratchOf(root),
    join(root, "a/b/c/new.md"),
    "new\n",
  );
  assert.equal(await readFile(join(root, "a/b/c/new.md"), "utf8"), "new\n");
  await removeCheckedFile(join(keys, "id"));
  await removeCheckedFile(join(keys, "id"));
  await removeCheckedFile(join(root, "missing", "id"));
  assert.deepEqual(await readdir(keys), []);
  await assert.rejects(makeCheckedFolders(keys, root), /outside/);
});

test(
  "a replacement makes the scratch folder and stages there, else beside the file",
  links,
  async () => {
    const { root, keys, secrets } = await rootBesideSecrets();
    const scratch = join(root, ".conotes", "tmp");
    const staged: string[][] = [];
    const look = (folder: string) => () => {
      staged.push(readdirSync(folder).filter((name) => name.endsWith(".tmp")));
    };
    const key = join(keys, "id");
    await replaceCheckedFile(scratchOf(root), key, "a\n", look(scratch));
    await replaceCheckedFile(scratchOf(root), key, "b\n", look(scratch));
    await rm(join(root, ".conotes"), { recursive: true });
    await symlink(secrets, join(root, ".conotes"));
    await replaceCheckedFile(scratchOf(root), key, "c\n", look(keys));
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
  "a write or replacement never goes through a hard link and keeps the file's mode",
  links,
  async () => {
    const { root, keys, secrets, untouched } = await rootBesideSecrets();
    const key = join(keys, "id");
    await rm(key);
    await link(join(secrets, "id"), key);
    await writeCheckedFile(key, "written\n");
    assert.equal(await readFile(key, "utf8"), "written\n");
    await untouched();
    const script = join(keys, "run.sh");
    await writeFile(script, "echo one\n", { mode: 0o750 });
    await chmod(script, 0o750);
    await writeCheckedFile(script, "echo two\n");
    assert.equal((await stat(script)).mode & 0o777, 0o750);
    await replaceCheckedFile(scratchOf(root), script, "echo three\n");
    assert.equal((await stat(script)).mode & 0o777, 0o750);
    assert.equal(await readFile(script, "utf8"), "echo three\n");
    const locked = join(keys, "locked");
    await writeFile(locked, "keep\n");
    await chmod(locked, 0o444);
    await assert.rejects(writeCheckedFile(locked, "x"), /read-only/);
    assert.equal(await readFile(locked, "utf8"), "keep\n");
  },
);

test(
  "an edit that lands in place after the rename is put back, and kept when it cannot be",
  links,
  async () => {
    const { root, keys } = await rootBesideSecrets();
    const key = join(keys, "id");
    const scratch = join(root, ".conotes", "tmp");
    const editLate = (expected: string, edit: string, after: () => void) => {
      let calls = 0;
      return (bytes: Buffer | null) => {
        calls += 1;
        if (calls === 1) return bytes?.toString("utf8") === expected;
        const kept = readdirSync(scratch);
        assert.equal(kept.length, 1);
        writeFileSync(join(scratch, kept[0] ?? ""), edit);
        after();
        return false;
      };
    };
    const save = (unchanged: (bytes: Buffer | null) => boolean) =>
      replaceCheckedFileIfUnchanged(
        scratchOf(root),
        key,
        "saved\n",
        unchanged,
        () => undefined,
      );
    assert.equal(
      await save(editLate("inside\n", "late\n", () => undefined)),
      false,
    );
    assert.equal(await readFile(key, "utf8"), "late\n");
    assert.deepEqual(readdirSync(scratch), []);
    const blockName = () => {
      rmSync(key);
      mkdirSync(key);
      writeFileSync(join(key, "inside"), "");
    };
    await assert.rejects(
      save(editLate("late\n", "later\n", blockName)),
      /kept at/,
    );
    const kept = readdirSync(scratch);
    assert.equal(kept.length, 1);
    assert.equal(
      await readFile(join(scratch, kept[0] ?? ""), "utf8"),
      "later\n",
    );
  },
);

test(
  "a compare-and-swap replaces only what was expected and never reads through a link",
  links,
  async () => {
    const { root, keys, secrets, untouched } = await rootBesideSecrets();
    const key = join(keys, "id");
    const is = (text: string | null) => (bytes: Buffer | null) =>
      (bytes === null ? null : bytes.toString("utf8")) === text;
    const swap = (
      expected: string | null,
      content: string,
      replacing = () => undefined,
    ) =>
      replaceCheckedFileIfUnchanged(
        scratchOf(root),
        key,
        content,
        is(expected),
        replacing,
      );
    assert.equal(await swap("other\n", "x\n"), false);
    assert.equal(await swap("inside\n", "next\n"), true);
    assert.equal(await readFile(key, "utf8"), "next\n");
    assert.equal(
      await swap("next\n", "lost\n", () => {
        writeFileSync(key, "edited in place\n");
      }),
      false,
    );
    assert.equal(await readFile(key, "utf8"), "edited in place\n");
    await rm(key);
    assert.equal(await swap(null, "new\n"), true);
    assert.equal(await readFile(key, "utf8"), "new\n");
    await rm(key);
    await symlink(join(secrets, "id"), key);
    assert.equal(await swap("PRIVATE KEY\n", "x\n"), false);
    assert.equal(await swap(null, "over the link\n"), true);
    assert.equal(await readFile(key, "utf8"), "over the link\n");
    await rm(join(root, ".conotes"), { recursive: true, force: true });
    await symlink(secrets, join(root, ".conotes"));
    assert.equal(
      await swap("over the link\n", "staged\n", () => {
        assert.deepEqual(readdirSync(secrets), ["id"]);
      }),
      true,
    );
    assert.deepEqual(await readdir(keys), ["id"]);
    await untouched();
  },
);

test(
  "reading a pipe inside the root refuses at once instead of waiting for a writer",
  links,
  async () => {
    const { keys } = await rootBesideSecrets();
    const pipe = join(keys, "pipe");
    execFileSync("mkfifo", [pipe]);
    const outcome = await Promise.race([
      readCheckedFile(pipe).then(
        () => "read",
        () => "refused",
      ),
      new Promise<string>((resolve) =>
        setTimeout(() => {
          resolve("waiting");
        }, 1000),
      ),
    ]);
    if (outcome === "waiting") {
      closeSync(openSync(pipe, constants.O_WRONLY | constants.O_NONBLOCK));
    }
    assert.equal(outcome, "refused");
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
    await assert.rejects(
      replaceCheckedFile(scratchOf(root), join(keys, "id"), "x"),
      refused,
    );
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
    await replaceCheckedFile(scratchOf(dirname(keys)), key, "replaced\n");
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
    const cwd = process.cwd();
    const stays = async (work: Promise<unknown>) => {
      await work.catch(() => undefined);
      if (process.cwd() !== cwd) leaks.push(`cwd ${process.cwd()}`);
    };
    await whileSwapping(keys, secrets, async () => {
      const read = await readCheckedText(join(keys, "id")).catch(() => "");
      if (read.includes("PRIVATE")) leaks.push("read");
      await stays(writeCheckedFile(join(keys, "id"), "w"));
      await stays(writeCheckedFile(join(keys, "made"), "w"));
      await stays(replaceCheckedFile(scratchOf(root), join(keys, "id"), "r"));
      await stays(
        replaceCheckedFileIfUnchanged(
          scratchOf(root),
          join(keys, "id"),
          "s",
          (bytes) => bytes !== null,
          () => undefined,
        ),
      );
      await stays(removeCheckedFile(join(keys, "made")));
      await stays(makeCheckedFolders(root, join(keys, "deeper")));
      await rm(join(root, "keys", "deeper"), { recursive: true, force: true });
    });
    assert.deepEqual(leaks, []);
    await untouched();
  },
);

test(
  "a move between folders lands, refuses a swapped target, and keeps a file it cannot put back",
  links,
  async () => {
    const { root, keys, secrets, untouched } = await rootBesideSecrets();
    const cwd = process.cwd();
    const shelf = join(root, "shelf");
    await mkdir(shelf);
    assert.equal(
      await moveCheckedFile(join(keys, "id"), join(shelf, "id")),
      true,
    );
    assert.deepEqual(await readdir(keys), []);
    assert.equal(await readFile(join(shelf, "id"), "utf8"), "inside\n");
    assert.equal(
      await moveCheckedFile(join(keys, "id"), join(shelf, "x")),
      false,
    );
    await swapForLink(keys, secrets);
    await assert.rejects(
      moveCheckedFile(join(shelf, "id"), join(keys, "id")),
      refused,
    );
    assert.equal(process.cwd(), cwd);
    assert.deepEqual(await readdir(shelf), ["id"]);
    await untouched();
    const rename = fs.renameSync;
    let calls = 0;
    fs.renameSync = (from, to) => {
      calls += 1;
      if (calls > 1) throw Object.assign(new Error("no room"), { code: "EIO" });
      rename(from, to);
    };
    syncBuiltinESMExports();
    try {
      await assert.rejects(
        moveCheckedFile(join(shelf, "id"), join(root, "id")),
        (error: Error) => {
          assert.match(error.message, /kept at .*\.conotes-.*\.tmp/);
          assert.ok(error.cause instanceof Error);
          assert.match(error.cause.message, /no room/);
          return true;
        },
      );
    } finally {
      fs.renameSync = rename;
      syncBuiltinESMExports();
    }
    assert.equal(process.cwd(), cwd);
    const kept = await readdir(shelf);
    assert.equal(kept.length, 1);
    assert.match(kept[0] ?? "", /^\.conotes-.*\.tmp$/);
    assert.equal(
      await readFile(join(shelf, kept[0] ?? ""), "utf8"),
      "inside\n",
    );
  },
);
