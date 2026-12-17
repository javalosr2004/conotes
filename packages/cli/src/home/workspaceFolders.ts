import type { Stats } from "node:fs";
import {
  mkdir,
  readFile,
  readdir,
  realpath,
  stat,
  writeFile,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import { workspaceFileSchema } from "@conotes/protocol";
import { ApiRefusal } from "@conotes/server";

export const welcomePage = `Your pages are Markdown files in this folder, so any editor can open them and agents can work on them with their own tools.

- Type \`/\` on an empty line for headings, lists, tables and more.
- Open **Chat** at the top right to write and edit with an agent.
- Add pages from the sidebar, and drag them to change the order.
`;

export async function statOrNull(path: string): Promise<Stats | null> {
  return stat(path).catch(() => null);
}

export async function workspaceIdIn(folder: string): Promise<string | null> {
  const text = await readFile(
    join(folder, ".conotes", "workspace.json"),
    "utf8",
  ).catch(() => null);
  if (text === null) return null;
  try {
    return workspaceFileSchema.parse(JSON.parse(text)).id;
  } catch {
    return null;
  }
}

export async function workspaceAt(folder: string): Promise<string | null> {
  return (await workspaceIdIn(folder)) === null ? null : folder;
}

export async function suggestedName(location: string): Promise<string> {
  for (let count = 1; ; count += 1) {
    const name = count === 1 ? "My notes" : `My notes ${String(count)}`;
    if ((await statOrNull(join(location, name))) === null) return name;
  }
}

export async function makeWorkspaceFolder(
  location: string,
  name: string,
  defaultLocation: string,
): Promise<string> {
  if (location === defaultLocation) await mkdir(location, { recursive: true });
  if (!(await statOrNull(location))?.isDirectory()) {
    throw new ApiRefusal("not-found", "That folder does not exist");
  }
  const folder = join(location, name);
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
  homeFolder: string,
): Promise<string> {
  const real = await realpath(folder).catch(() => null);
  if (real === null || !(await statOrNull(real))?.isDirectory()) {
    throw new ApiRefusal("not-found", "That folder does not exist");
  }
  if (real === (await realpath(homeFolder).catch(() => homeFolder))) {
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
  return real;
}
