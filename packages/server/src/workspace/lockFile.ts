import { readFile, rm, writeFile } from "node:fs/promises";

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

async function holder(path: string): Promise<number | null> {
  const pid = Number((await readFile(path, "utf8")).trim());
  return Number.isInteger(pid) && pid > 0 && processAlive(pid) ? pid : null;
}

export async function takeLock(path: string): Promise<() => Promise<void>> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await writeFile(path, `${process.pid}\n`, { flag: "wx" });
      return () => rm(path, { force: true });
    } catch (error) {
      if (!(
        error instanceof Error &&
        "code" in error &&
        error.code === "EEXIST"
      ))
        throw error;
      const pid = await holder(path);
      if (pid !== null) {
        throw new Error(`Another CoNotes process (pid ${pid}) holds ${path}`, {
          cause: error,
        });
      }
      await rm(path, { force: true });
    }
  }
  throw new Error(`Could not take the lock ${path}`);
}
