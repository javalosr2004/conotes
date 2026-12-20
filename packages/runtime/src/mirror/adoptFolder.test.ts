import assert from "node:assert/strict";
import {
  access,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { adoptFolder } from "./adoptFolder";
import { Mirror } from "./mirror";

test("a folder that was uploaded follows the server, and edits made since are kept", async () => {
  const root = await mkdtemp(join(tmpdir(), "conotes-adopt-"));
  after(() => rm(root, { recursive: true, force: true }));
  const folder = join(root, "Garden");
  const stateFolder = join(root, "state");
  await mkdir(folder);
  const uploaded = new Map<string, number>();
  for (const name of ["Same.md", "Gone.md", "Edited.csv", "Edited gone.md"]) {
    await writeFile(join(folder, name), "before\n");
    uploaded.set(name, (await stat(join(folder, name))).ctimeMs);
  }
  await writeFile(join(folder, ".env"), "SECRET=1");
  await new Promise((wait) => setTimeout(wait, 20));
  await writeFile(join(folder, "Edited.csv"), "edited here\n");
  await writeFile(join(folder, "Edited gone.md"), "edited here\n");

  await adoptFolder(stateFolder, folder, uploaded);
  const mirror = await Mirror.open({
    folder,
    stateFolder,
    send: () => undefined,
    fetchFile: () => Promise.reject(new Error("no fetching here")),
    uploadFile: (path) => Promise.resolve(path),
    settleMs: 20,
  });
  after(() => {
    mirror.close();
  });
  mirror.connected();
  for (const [path, content] of [
    ["Same.md", "from the server\n"],
    ["Edited.csv", "before\n"],
  ] as const) {
    mirror.serverWrote({
      v: 1,
      type: "file.update",
      seq: 1,
      path,
      content,
      version: null,
    });
  }
  mirror.serverWrote({
    v: 1,
    type: "mirror.caughtUp",
    seq: 1,
    epoch: "1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
    paths: ["Same.md", "Edited.csv"],
  });
  await mirror.ready();

  const read = (name: string): Promise<string> =>
    readFile(join(folder, name), "utf8");
  assert.equal(await read("Same.md"), "from the server\n");
  assert.equal(await read("Edited.csv"), "edited here\n");
  assert.equal(await read("Edited gone.md"), "edited here\n");
  assert.equal(await read(".env"), "SECRET=1");
  await assert.rejects(access(join(folder, "Gone.md")));
  assert.deepEqual(
    (await readdir(folder)).filter((name) => name.includes("copy")),
    [],
  );
});
