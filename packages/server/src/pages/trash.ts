import { isMarkdownName, withoutMarkdownExtension } from "@conotes/core";
import { randomUUID } from "node:crypto";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join, posix, relative } from "node:path";
import { moveCheckedFile } from "@conotes/disk";
import { moveAppFiles } from "./appFiles";
import { pageTarget } from "../disk/realTarget";
import { trashItemSchema } from "@conotes/protocol";
import type { TrashItem } from "@conotes/protocol";
import { readTextOrNull } from "../disk/files";
import type { FileTarget } from "../disk/realTarget";
import { childrenFolder, joinPath, pageFilePath } from "../workspace/scanTree";
import { statePath } from "../workspace/workspaceFolder";
import { RequestError } from "../workspace/requestError";
import { freeFileName, freeStem } from "./fileNames";
import {
  itemAt,
  placeInOrder,
  removeFromOrder,
  takenNames,
} from "./pageOperations";
import type { OperationsContext } from "./pageOperations";

export type ListedTrashItem = TrashItem & { id: string };

async function moveIfPresent(from: string, to: string): Promise<boolean> {
  try {
    await rename(from, to);
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return false;
    }
    throw error;
  }
}

async function newTrashItem(
  root: string,
  path: string,
  title: string,
): Promise<string> {
  const id = randomUUID();
  const files = statePath(root, "trash", id, "files");
  await mkdir(files, { recursive: true });
  const record: TrashItem = { path, title, at: new Date().toISOString() };
  await writeFile(
    statePath(root, "trash", id, "item.json"),
    `${JSON.stringify(record, null, 2)}\n`,
  );
  return files;
}

export async function trashContent(
  root: string,
  path: string,
  title: string,
  content: string,
): Promise<void> {
  const files = await newTrashItem(root, path, title);
  await writeFile(join(files, posix.basename(pageFilePath(path))), content);
}

export async function trashFile(
  root: string,
  path: string,
  target: FileTarget,
): Promise<void> {
  const name = posix.basename(path);
  const files = await newTrashItem(root, path, withoutMarkdownExtension(name));
  const inTrash = join(target.root, relative(root, files), name);
  await moveCheckedFile(target.absolute, inTrash);
}

export async function trashItem(
  context: OperationsContext,
  path: string,
): Promise<void> {
  const tree = context.tree();
  const item = itemAt(tree, path);
  const folder = item.entry.kind === "page" ? childrenFolder(path) : null;
  for (const live of tree.items) {
    const id = live.entry.id;
    const inside =
      live === item ||
      (folder !== null && live.entry.path.startsWith(`${folder}/`));
    if (id === null || !inside || context.pages.liveDoc(id) === null) continue;
    await context.pages.flush(id);
    await context.pages.gone(id, live.entry.title, "trashed", true);
  }
  const files = await newTrashItem(context.root, path, item.entry.title);
  const file = item.entry.kind === "page" ? pageFilePath(path) : path;
  if (folder === null) {
    const source = await pageTarget(context.root, file);
    await moveAppFiles(
      source.absolute,
      join(source.root, relative(context.root, files), posix.basename(file)),
    );
  } else {
    await moveIfPresent(
      join(context.root, file),
      join(files, posix.basename(file)),
    );
    await moveIfPresent(
      join(context.root, folder),
      join(files, posix.basename(folder)),
    );
  }
  await removeFromOrder(context.state, item.folder, item.name);
  await context.rescan();
}

async function readItem(root: string, id: string): Promise<TrashItem | null> {
  const text = await readTextOrNull(statePath(root, "trash", id, "item.json"));
  if (text === null) return null;
  const parsed = trashItemSchema.safeParse(JSON.parse(text));
  return parsed.success ? parsed.data : null;
}

export async function listTrash(root: string): Promise<ListedTrashItem[]> {
  const ids = await readdir(statePath(root, "trash")).catch((): string[] => []);
  const items: ListedTrashItem[] = [];
  for (const id of ids) {
    const item = await readItem(root, id);
    if (item !== null) items.push({ ...item, id });
  }
  return items.sort((a, b) => b.at.localeCompare(a.at));
}

export async function restoreTrash(
  context: OperationsContext,
  id: string,
): Promise<void> {
  const item = await readItem(context.root, id);
  if (item === null) throw new RequestError("not-found", "Not in the trash");
  const folder =
    posix.dirname(item.path) === "." ? "" : posix.dirname(item.path);
  const name = posix.basename(item.path);
  const taken = await takenNames(context.root, folder);
  const files = statePath(context.root, "trash", id, "files");
  const stored = await readdir(files).catch((): string[] => []);
  const isFile = stored.includes(name) && !isMarkdownName(name);
  const stem = isFile ? "" : freeStem(childrenFolder(name), taken);
  await mkdir(join(context.root, folder), { recursive: true });
  if (isFile) {
    const restored = freeFileName(name, taken);
    const target = await pageTarget(context.root, join(folder, restored));
    await moveAppFiles(
      join(target.root, relative(context.root, files), name),
      target.absolute,
    );
    await placeInOrder(context.state, context.tree(), folder, restored, null);
  } else {
    const oldStem = childrenFolder(name);
    await moveIfPresent(
      join(files, `${oldStem}.md`),
      join(context.root, joinPath(folder, `${stem}.md`)),
    );
    await moveIfPresent(
      join(files, oldStem),
      join(context.root, joinPath(folder, stem)),
    );
    const hasFile = stored.includes(`${oldStem}.md`);
    await placeInOrder(
      context.state,
      context.tree(),
      folder,
      hasFile ? `${stem}.md` : stem,
      null,
    );
  }
  await rm(statePath(context.root, "trash", id), {
    recursive: true,
    force: true,
  });
  await context.rescan();
}
