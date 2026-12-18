import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { readFile, realpath, rm, stat, writeFile } from "node:fs/promises";

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

function bootTicksAt(pid: number): string | null {
  try {
    const line = readFileSync(`/proc/${String(pid)}/stat`, "utf8");
    const ticks = line.slice(line.lastIndexOf(")") + 2).split(" ")[19];
    return ticks === undefined ? null : `boot+${ticks}`;
  } catch {
    return null;
  }
}

function startedAt(pid: number): string | null {
  const ticks = bootTicksAt(pid);
  if (ticks !== null) return ticks;
  try {
    const started = execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return started === "" ? null : started;
  } catch {
    return null;
  }
}

export class LockHeld extends Error {
  constructor(
    readonly pid: number,
    path: string,
    options: ErrorOptions,
  ) {
    super(
      `Another CoNotes process (pid ${String(pid)}) holds ${path}`,
      options,
    );
  }
}

const heldHere = new Set<string>();

async function holder(path: string): Promise<number | null> {
  const text = (await readFile(path, "utf8")).trim();
  const [first = "", ...rest] = text.split(" ");
  const pid = Number(first);
  if (!Number.isInteger(pid) || pid <= 0 || !processAlive(pid)) return null;
  if (pid === process.pid) {
    return heldHere.has(await realpath(path)) ? pid : null;
  }
  const started = startedAt(pid);
  if (started === null) return pid;
  const recorded = rest.join(" ").trim();
  if (recorded !== "") return recorded === started ? pid : null;
  if (started.startsWith("boot+")) return pid;
  const lockedAt = (await stat(path)).mtimeMs;
  return Date.parse(started) > lockedAt ? null : pid;
}

export async function takeLock(path: string): Promise<() => Promise<void>> {
  const content = `${process.pid} ${startedAt(process.pid) ?? ""}`.trimEnd();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await writeFile(path, `${content}\n`, { flag: "wx" });
      const real = await realpath(path);
      heldHere.add(real);
      return async () => {
        heldHere.delete(real);
        await rm(path, { force: true });
      };
    } catch (error) {
      if (!(
        error instanceof Error &&
        "code" in error &&
        error.code === "EEXIST"
      ))
        throw error;
      const pid = await holder(path);
      if (pid !== null) {
        throw new LockHeld(pid, path, { cause: error });
      }
      await rm(path, { force: true });
    }
  }
  throw new Error(`Could not take the lock ${path}`);
}
