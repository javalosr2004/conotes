import { stat } from "node:fs/promises";
import { join } from "node:path";
import { mirrorFileLimit } from "@conotes/protocol";
import { conotesHome } from "../settings/runtimeSettings";
import { readForSync } from "../watch/folderState";
import { MirrorState } from "./mirrorState";

export function mirrorStateFolder(home: string, runtimeId: string): string {
  return join(conotesHome(home), "mirrors", runtimeId);
}

export async function adoptFolder(
  stateFolder: string,
  folder: string,
  uploaded: ReadonlyMap<string, number>,
): Promise<void> {
  const state = await MirrorState.load(stateFolder);
  for (const [path, changedAt] of uploaded) {
    const file = await readForSync(folder, path);
    const info = await stat(join(folder, path)).catch(() => null);
    if (file === null || file === "folder" || info === null) continue;
    if (info.ctimeMs !== changedAt || info.size > mirrorFileLimit) continue;
    await state.keep(path, { hash: file.hash, version: null }, file.text);
  }
  await state.flush();
}

export async function resumeFolder(
  stateFolder: string,
  folder: string,
): Promise<void> {
  const state = await MirrorState.load(stateFolder);
  for (const path of state.paths()) {
    if ((await readForSync(folder, path)) === null) state.forget(path);
  }
  state.startOver();
  await state.flush();
}
