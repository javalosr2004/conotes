import { constants } from "node:fs";
import { open, readlink } from "node:fs/promises";
import type { FileHandle } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

const noLinkAnywhereOnDarwin = 0x20000000;

function changed(): Error {
  return new Error("The path changed while it was opened");
}

function isLoop(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ELOOP";
}

async function openOnLinux(real: string, flags: number): Promise<FileHandle> {
  const folder = await open(
    dirname(real),
    constants.O_RDONLY | constants.O_DIRECTORY,
  );
  try {
    const opened = `/proc/self/fd/${String(folder.fd)}`;
    const where = await readlink(opened).catch(() => null);
    if (where === null) {
      return await open(real, flags | constants.O_NOFOLLOW, 0o666);
    }
    if (where !== dirname(real)) throw changed();
    return await open(
      join(opened, basename(real)),
      flags | constants.O_NOFOLLOW,
      0o666,
    );
  } finally {
    await folder.close();
  }
}

async function openChecked(real: string, flags: number): Promise<FileHandle> {
  try {
    if (process.platform === "darwin") {
      return await open(real, flags | noLinkAnywhereOnDarwin, 0o666);
    }
    if (process.platform === "linux") return await openOnLinux(real, flags);
    return await open(real, flags, 0o666);
  } catch (error) {
    throw isLoop(error) ? changed() : error;
  }
}

export async function readCheckedFile(real: string): Promise<string> {
  const handle = await openChecked(real, constants.O_RDONLY);
  try {
    return await handle.readFile("utf8");
  } finally {
    await handle.close();
  }
}

export async function writeCheckedFile(
  real: string,
  content: string,
): Promise<void> {
  const handle = await openChecked(
    real,
    constants.O_WRONLY | constants.O_CREAT,
  );
  try {
    await handle.truncate(0);
    await handle.writeFile(content);
  } finally {
    await handle.close();
  }
}
