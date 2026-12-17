import { randomUUID } from "node:crypto";
import type { Stats } from "node:fs";
import {
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { freeWorkspaceName, workspaceFileSchema } from "@conotes/protocol";
import type { WorkspaceFile } from "@conotes/protocol";
import { ApiRefusal } from "@conotes/server";

export const welcomePage = `Your pages are Markdown files in this folder, so any editor can open them and agents can work on them with their own tools.

- Type \`/\` on an empty line for headings, lists, tables and more.
- Open **Chat** at the top right to write and edit with an agent.
- Add pages from the sidebar, and drag them to change the order.
`;

export async function statOrNull(path: string): Promise<Stats | null> {
  return stat(path).catch(() => null);
}

async function workspaceFileIn(folder: string): Promise<WorkspaceFile | null> {
  const text = await readFile(
    join(folder, ".conotes", "workspace.json"),
    "utf8",
  ).catch(() => null);
  if (text === null) return null;
  try {
    return workspaceFileSchema.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

export async function workspaceIdIn(folder: string): Promise<string | null> {
  return (await workspaceFileIn(folder))?.id ?? null;
}

export async function settleWorkspaceFile(
  folder: string,
  change: { newId: boolean; takenNames: readonly string[] },
): Promise<string | null> {
  const file = await workspaceFileIn(folder);
  if (file === null) return null;
  const name = freeWorkspaceName(file.name, change.takenNames);
  if (!change.newId && name === file.name) return null;
  const path = join(folder, ".conotes", "workspace.json");
  const temporary = `${path}.${randomUUID()}`;
  const changed: WorkspaceFile = {
    ...file,
    id: change.newId ? randomUUID() : file.id,
    name,
  };
  await writeFile(temporary, `${JSON.stringify(changed, null, 2)}\n`);
  await rename(temporary, path);
  return name === file.name ? null : file.name;
}

export async function workspaceAt(folder: string): Promise<string | null> {
  return (await workspaceIdIn(folder)) === null ? null : folder;
}

export async function suggestedName(
  location: string,
  takenNames: readonly string[],
): Promise<string> {
  const taken = [...takenNames];
  for (;;) {
    const name = freeWorkspaceName("My notes", taken);
    if ((await statOrNull(join(location, name))) === null) return name;
    taken.push(name);
  }
}

export interface MirrorPlace {
  server: string;
  folder: string;
}

function within(child: string, parent: string): boolean {
  const path = relative(parent, child);
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
}

async function realOrResolved(path: string): Promise<string> {
  return realpath(path).catch(() => resolve(path));
}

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

export async function refuseUnsafeFolder(
  real: string,
  homeFolder: string,
  mirrors: readonly MirrorPlace[],
): Promise<void> {
  if (real === (await realOrResolved(homeFolder))) {
    throw new ApiRefusal(
      "bad-request",
      "Choose a folder of notes inside your home folder, not the whole home folder",
    );
  }
  if (dirname(real) === real) {
    throw new ApiRefusal(
      "bad-request",
      "Choose a folder of notes, not the whole disk",
    );
  }
  const home = await realOrResolved(homeFolder);
  if (
    real.split(sep).some((part) => part.startsWith(".")) ||
    [...systemFolders, join(home, "Library")].some((folder) =>
      within(real, folder),
    )
  ) {
    throw new ApiRefusal(
      "bad-request",
      "CoNotes does not open hidden or system folders, such as ~/.ssh. Choose a folder of notes.",
    );
  }
  for (const mirror of mirrors) {
    const folder = await realOrResolved(mirror.folder);
    const host = new URL(mirror.server).host;
    if (within(real, folder)) {
      throw new ApiRefusal(
        "conflict",
        `This folder is part of this computer's copy of a workspace on ${host}. Open it there instead.`,
      );
    }
    if (within(folder, real)) {
      throw new ApiRefusal(
        "conflict",
        `This folder holds this computer's copy of a workspace on ${host}. Choose a folder that does not.`,
      );
    }
  }
}

export async function makeWorkspaceFolder(
  location: string,
  name: string,
  defaultLocation: string,
  refuse: (folder: string) => Promise<void>,
): Promise<string> {
  if (location === defaultLocation) await mkdir(location, { recursive: true });
  const real = await realpath(location).catch(() => null);
  if (real === null || !(await statOrNull(real))?.isDirectory()) {
    throw new ApiRefusal("not-found", "That folder does not exist");
  }
  const folder = join(real, name);
  await refuse(folder);
  const existing = await statOrNull(folder);
  const empty =
    existing?.isDirectory() === true && (await readdir(folder)).length === 0;
  if (existing !== null && !empty) {
    throw new ApiRefusal(
      "conflict",
      `${location} already has something called “${name}”. Choose another name, or open that folder instead.`,
    );
  }
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "Welcome.md"), welcomePage, { flag: "wx" });
  return folder;
}

export async function folderToOpen(
  folder: string,
  refuse: (folder: string) => Promise<void>,
): Promise<string> {
  const real = await realpath(folder).catch(() => null);
  if (real === null || !(await statOrNull(real))?.isDirectory()) {
    throw new ApiRefusal("not-found", "That folder does not exist");
  }
  await refuse(real);
  return real;
}
