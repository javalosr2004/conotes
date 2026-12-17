import { randomUUID } from "node:crypto";
import {
  chmod,
  link,
  mkdir,
  open,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { z } from "zod";

const lockWaitMs = 10_000;

function codeOf(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

async function read<T>(
  path: string,
  schema: z.ZodType<T>,
  ownerOnly: boolean,
): Promise<T | null> {
  try {
    const file = await open(path, "r").catch((error: unknown) => {
      if (codeOf(error) === "ENOENT") return null;
      throw error;
    });
    if (file === null) return null;
    try {
      if (ownerOnly && ((await file.stat()).mode & 0o077) !== 0) {
        await file.chmod(0o600);
      }
      return schema.parse(JSON.parse(await file.readFile("utf8")));
    } finally {
      await file.close();
    }
  } catch (error) {
    throw new Error(`Could not read ${path}: ${String(error)}`, {
      cause: error,
    });
  }
}

async function write(
  path: string,
  value: unknown,
  ownerOnly: boolean,
): Promise<void> {
  await mkdir(dirname(path), {
    recursive: true,
    ...(ownerOnly ? { mode: 0o700 } : {}),
  });
  const temporary = `${path}.${randomUUID()}`;
  await writeFile(
    temporary,
    `${JSON.stringify(value, null, 2)}\n`,
    ownerOnly ? { mode: 0o600 } : {},
  );
  if (ownerOnly) await chmod(temporary, 0o600);
  await rename(temporary, path);
}

function running(pid: number): boolean {
  if (!Number.isSafeInteger(pid) || pid <= 0 || pid === process.pid) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return codeOf(error) === "EPERM";
  }
}

async function readLock(lock: string): Promise<string | null> {
  return readFile(lock, "utf8").catch((error: unknown) => {
    if (codeOf(error) === "ENOENT") return null;
    throw error;
  });
}

async function breakStaleLock(lock: string, stale: string): Promise<void> {
  const moved = `${lock}.${randomUUID()}`;
  try {
    await rename(lock, moved);
  } catch (error) {
    if (codeOf(error) === "ENOENT") return;
    throw error;
  }
  if ((await readLock(moved)) !== stale) {
    await link(moved, lock).catch(() => undefined);
  }
  await unlink(moved);
}

async function takeLock(lock: string, mine: string): Promise<boolean> {
  const offer = `${lock}.${randomUUID()}`;
  await writeFile(offer, mine, { mode: 0o600 });
  try {
    await link(offer, lock);
    return true;
  } catch (error) {
    if (codeOf(error) === "EEXIST") return false;
    throw error;
  } finally {
    await unlink(offer);
  }
}

async function lockFile(path: string): Promise<() => Promise<void>> {
  const lock = `${path}.lock`;
  const mine = `${String(process.pid)} ${randomUUID()}\n`;
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const deadline = Date.now() + lockWaitMs;
  while (!(await takeLock(lock, mine))) {
    const held = await readLock(lock);
    if (held === null) continue;
    const pid = Number.parseInt(held, 10);
    if (!running(pid)) {
      await breakStaleLock(lock, held);
      continue;
    }
    if (Date.now() > deadline) {
      throw new Error(
        `Could not change ${path}: process ${String(pid)} kept it locked`,
      );
    }
    await sleep(5 + Math.random() * 20);
  }
  return async () => {
    if ((await readLock(lock)) === mine) await unlink(lock);
  };
}

const queues = new Map<string, Promise<unknown>>();

async function change<T, R>(
  path: string,
  schema: z.ZodType<T>,
  ownerOnly: boolean,
  update: (current: T | null) => { file: T | null; result: R },
): Promise<R> {
  const unlock = await lockFile(path);
  try {
    const current = await read(path, schema, ownerOnly);
    const { file, result } = update(current);
    if (file !== null && file !== current) await write(path, file, ownerOnly);
    return result;
  } finally {
    await unlock();
  }
}

function inOrder<R>(file: string, run: () => Promise<R>): Promise<R> {
  const path = resolve(file);
  const next = (queues.get(path) ?? Promise.resolve())
    .catch(() => undefined)
    .then(run);
  queues.set(path, next);
  const forget = (): void => {
    if (queues.get(path) === next) queues.delete(path);
  };
  void next.then(forget, forget);
  return next;
}

async function afterWrites(path: string): Promise<void> {
  await queues.get(resolve(path))?.catch(() => undefined);
}

export async function readJsonFile<T>(
  path: string,
  schema: z.ZodType<T>,
): Promise<T | null> {
  await afterWrites(path);
  return read(path, schema, false);
}

export async function readOwnerOnly<T>(
  path: string,
  schema: z.ZodType<T>,
): Promise<T | null> {
  await afterWrites(path);
  return read(path, schema, true);
}

export function changeJsonFile<T, R>(
  path: string,
  schema: z.ZodType<T>,
  update: (current: T | null) => { file: T | null; result: R },
): Promise<R> {
  return inOrder(path, () => change(path, schema, false, update));
}

export function changeOwnerOnly<T, R>(
  path: string,
  schema: z.ZodType<T>,
  update: (current: T | null) => { file: T | null; result: R },
): Promise<R> {
  return inOrder(path, () => change(path, schema, true, update));
}
