import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  mkdir,
  readFile,
  readdir,
  rm,
  symlink,
  utimes,
  writeFile,
} from "node:fs/promises";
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
    `    file: { items: [...(current?.items ?? []), ${JSON.stringify(`${writer}-`)} + index] },`,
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

async function endedPid(): Promise<number> {
  const ended = spawn(process.execPath, ["-e", ""]);
  await exitCode(ended);
  return ended.pid ?? 0;
}

function assertAllArrived(
  items: readonly string[],
  writers: readonly string[],
  count: number,
): void {
  assert.equal(items.length, writers.length * count);
  for (const writer of writers) {
    assert.deepEqual(
      items.filter((item) => item.startsWith(`${writer}-`)),
      Array.from({ length: count }, (_, index) => `${writer}-${String(index)}`),
    );
  }
}

test("processes changing one file at once, starting from a stale lock, lose no change", async () => {
  const folder = await temporaryFolder("conotes-json-race-");
  const path = join(folder, ".conotes", "list.json");
  await mkdir(join(folder, ".conotes"));
  await writeFile(`${path}.lock`, `${String(await endedPid())} gone\n`);
  const writers = ["a", "b", "c", "d", "e", "f"];
  const count = 40;
  const children = writers.map((writer) => appendFrom(writer, path, count));
  assert.deepEqual(
    await Promise.all(children.map(exitCode)),
    writers.map(() => 0),
  );
  const items = (await readJsonFile(path, listSchema))?.items ?? [];
  assertAllArrived(items, writers, count);
  assert.deepEqual(await readdir(join(folder, ".conotes")), ["list.json"]);
});

test("writers reaching one file by different paths, starting from a stale lock, lose no change", async () => {
  const stale = `${String(await endedPid())} gone\n`;
  const writers = Array.from({ length: 12 }, (_, index) => `w${String(index)}`);
  const count = 3;
  for (let round = 0; round < 10; round += 1) {
    const folder = await temporaryFolder("conotes-json-aliases-");
    await mkdir(join(folder, "data"));
    for (const writer of writers) {
      await symlink(join(folder, "data"), join(folder, writer));
    }
    const path = (writer: string) => join(folder, writer, "list.json");
    await writeFile(`${path("data")}.lock`, stale);
    await Promise.all(
      writers.map(async (writer) => {
        for (let index = 0; index < count; index += 1) {
          await changeJsonFile(path(writer), listSchema, (current) => ({
            file: {
              items: [...(current?.items ?? []), `${writer}-${String(index)}`],
            },
            result: undefined,
          }));
        }
      }),
    );
    const items = (await readJsonFile(path("data"), listSchema))?.items ?? [];
    assertAllArrived(items, writers, count);
    assert.deepEqual(await readdir(join(folder, "data")), ["list.json"]);
  }
});

test("an old lock is taken over even when its pid now belongs to another process", async () => {
  const folder = await temporaryFolder("conotes-json-reused-");
  const path = join(folder, "list.json");
  const other = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"]);
  try {
    await writeFile(`${path}.lock`, `${String(other.pid)} reused\n`);
    const anHourAgo = new Date(Date.now() - 3_600_000);
    await utimes(`${path}.lock`, anHourAgo, anHourAgo);
    const started = Date.now();
    await changeJsonFile(path, listSchema, () => ({
      file: { items: ["after"] },
      result: undefined,
    }));
    assert.ok(Date.now() - started < 2000);
    assert.deepEqual(await readdir(folder), ["list.json"]);
  } finally {
    other.kill();
  }
});

test("a lock left by a process that ended is taken over", async () => {
  const folder = await temporaryFolder("conotes-json-stale-");
  const path = join(folder, "list.json");
  await writeFile(`${path}.lock`, `${String(await endedPid())} gone\n`);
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
