import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { temporaryFolder } from "../testing/runtimeHarness";
import { changeJsonFile, readJsonFile } from "./jsonFile";

const helper = fileURLToPath(new URL("./jsonFile.ts", import.meta.url));
const listSchema = z.strictObject({ items: z.array(z.string()) });

function appendFrom(writer: string, path: string, count: number) {
  const script = [
    `const { changeJsonFile } = await import(${JSON.stringify(helper)});`,
    "const schema = { parse: (value) => value };",
    `for (let index = 0; index < ${String(count)}; index += 1) {`,
    `  await changeJsonFile(${JSON.stringify(path)}, schema, (current) => ({`,
    `    file: { items: [...(current?.items ?? []), ${JSON.stringify(writer)} + index] },`,
    "    result: undefined,",
    "  }));",
    "}",
  ].join("\n");
  return spawn(
    process.execPath,
    ["--import", "tsx", "--input-type=module", "-e", script],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
}

function exitCode(child: ReturnType<typeof spawn>): Promise<number | null> {
  return new Promise((resolve) => child.once("exit", resolve));
}

test("two processes changing one file at once lose no change", async () => {
  const folder = await temporaryFolder("conotes-json-race-");
  const path = join(folder, ".conotes", "list.json");
  const count = 150;
  const writers = [appendFrom("a", path, count), appendFrom("b", path, count)];
  assert.deepEqual(await Promise.all(writers.map(exitCode)), [0, 0]);
  const items = (await readJsonFile(path, listSchema))?.items ?? [];
  assert.equal(items.length, 2 * count);
  for (const writer of ["a", "b"]) {
    assert.deepEqual(
      items.filter((item) => item.startsWith(writer)),
      Array.from({ length: count }, (_, index) => `${writer}${String(index)}`),
    );
  }
  assert.deepEqual(await readdir(join(folder, ".conotes")), ["list.json"]);
});

test("a lock left by a process that ended is taken over", async () => {
  const folder = await temporaryFolder("conotes-json-stale-");
  const path = join(folder, "list.json");
  const ended = spawn(process.execPath, ["-e", ""]);
  await exitCode(ended);
  await writeFile(`${path}.lock`, `${String(ended.pid)} gone\n`);
  await changeJsonFile(path, listSchema, () => ({
    file: { items: ["after"] },
    result: undefined,
  }));
  assert.deepEqual(await readJsonFile(path, listSchema), { items: ["after"] });
  assert.deepEqual(await readdir(folder), ["list.json"]);
});

test("a lock held by a running process is waited for, not broken", async () => {
  const folder = await temporaryFolder("conotes-json-held-");
  const path = join(folder, "list.json");
  const holder = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"]);
  try {
    await writeFile(`${path}.lock`, `${String(holder.pid)} held\n`);
    let done = false;
    const changing = changeJsonFile(path, listSchema, () => ({
      file: { items: ["waited"] },
      result: undefined,
    })).then(() => {
      done = true;
    });
    await sleep(300);
    assert.equal(done, false);
    assert.equal(
      await readFile(`${path}.lock`, "utf8"),
      `${String(holder.pid)} held\n`,
    );
    await rm(`${path}.lock`);
    await changing;
    assert.deepEqual(await readJsonFile(path, listSchema), {
      items: ["waited"],
    });
  } finally {
    holder.kill();
  }
});
