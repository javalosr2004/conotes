import { realpath } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { conotesHome } from "../settings/runtimeSettings";
import { hasDotSegment, within } from "../turns/pathRoots";

const systemFolders = [
  "/bin",
  "/boot",
  "/dev",
  "/etc",
  "/lib",
  "/proc",
  "/root",
  "/run",
  "/sbin",
  "/sys",
  "/usr",
  "/var/lib",
  "/var/db",
  "/Applications",
  "/Library",
  "/System",
  "/private/etc",
  "/private/var/db",
  "/private/var/root",
];

export const hiddenFolders =
  "CoNotes does not use hidden or system folders, such as ~/.ssh. Choose another folder.";

async function realOrResolved(path: string): Promise<string> {
  return realpath(path).catch(() => resolve(path));
}

export async function unsafeFolderReason(
  real: string,
  homeFolder: string,
): Promise<string | null> {
  const home = await realOrResolved(homeFolder);
  if (real === home) {
    return "Choose a folder inside your home folder, not the whole home folder";
  }
  if (dirname(real) === real) return "Choose a folder, not the whole disk";
  if (
    hasDotSegment(real) ||
    [...systemFolders, join(home, "Library")].some(
      (folder) => within(folder, real) !== null,
    )
  ) {
    return hiddenFolders;
  }
  const conotes = await realOrResolved(conotesHome(homeFolder));
  if (within(real, conotes) !== null || within(conotes, real) !== null) {
    return "This folder holds CoNotes’ own settings. Choose a folder inside your home folder.";
  }
  return null;
}
