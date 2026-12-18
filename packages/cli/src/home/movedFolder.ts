import { rename } from "node:fs/promises";
import { join } from "node:path";
import { stateFolderName } from "@conotes/core";
import { statOrNull } from "./workspaceFolders";

export async function setStateAside(folder: string): Promise<void> {
  const state = join(folder, stateFolderName);
  const aside = `${state}-before-move`;
  for (let count = 1; ; count += 1) {
    const free = count === 1 ? aside : `${aside}-${String(count)}`;
    if ((await statOrNull(free)) !== null) continue;
    await rename(state, free);
    return;
  }
}
