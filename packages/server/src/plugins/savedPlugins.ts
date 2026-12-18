import { readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  makeCheckedFolders,
  readCheckedText,
  replaceCheckedFile,
} from "@conotes/disk";
import { pluginIdSchema, savedPluginSchema } from "@conotes/protocol";
import type { InstalledPlugin } from "@conotes/protocol";
import { missingAsNull } from "../disk/files";

export type SavedPlugin = ReturnType<typeof savedPluginSchema.parse>;

export interface PluginPlace {
  base: string;
  folder: string;
}

const writes = new Map<string, Promise<void>>();

export async function inTurn<T>(
  file: string,
  run: () => Promise<T>,
): Promise<T> {
  const turn = (writes.get(file) ?? Promise.resolve()).then(run);
  const settled = turn.then(
    () => undefined,
    () => undefined,
  );
  writes.set(file, settled);
  await settled;
  if (writes.get(file) === settled) writes.delete(file);
  return turn;
}

export function pluginFile(folder: string, id: string): string {
  return join(folder, id, "plugin.json");
}

function parseSaved(source: string): SavedPlugin | null {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    return null;
  }
  const parsed = savedPluginSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export async function loadPlugin(
  folder: string,
  id: string,
): Promise<SavedPlugin | null> {
  if (!pluginIdSchema.safeParse(id).success) return null;
  const source = await missingAsNull(readCheckedText(pluginFile(folder, id)));
  if (source === null) return null;
  const saved = parseSaved(source);
  if (saved?.bundle.manifest.id !== id) return null;
  return saved;
}

export async function listPlugins(folder: string): Promise<InstalledPlugin[]> {
  const list: InstalledPlugin[] = [];
  const entries = (await missingAsNull(readdir(folder))) ?? [];
  for (const id of entries) {
    if (!pluginIdSchema.safeParse(id).success) continue;
    const saved = await loadPlugin(folder, id);
    if (saved !== null) {
      list.push({
        manifest: saved.bundle.manifest,
        enabled: saved.enabled,
        root: `/api/plugins/${id}/${saved.revision}/`,
      });
    }
  }
  return list;
}

export async function savePlugin(
  place: PluginPlace,
  id: string,
  saved: SavedPlugin,
): Promise<void> {
  const file = pluginFile(place.folder, id);
  await makeCheckedFolders(place.base, dirname(file));
  await replaceCheckedFile(
    { root: place.base, folder: join(place.base, "tmp") },
    file,
    JSON.stringify({ ...saved, bundle: saved.bundle.files }),
  );
}
