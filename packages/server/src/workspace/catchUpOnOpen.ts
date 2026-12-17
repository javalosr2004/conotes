import { readdir } from "node:fs/promises";
import type { WritePause } from "../disk/writePause";
import type { LivePages } from "../sync/livePages";
import { upgradeWorkspaceFormat } from "./formatUpgrade";
import type { Tree } from "./scanTree";
import { statePath } from "./workspaceFolder";

export interface OpeningWorkspace {
  folder: string;
  tree: () => Tree;
  pages: LivePages;
  pause: WritePause;
  rescan: () => Promise<void>;
}

export async function catchUpOnOpen(opening: OpeningWorkspace): Promise<void> {
  const names = await readdir(statePath(opening.folder, "log")).catch(
    (): string[] => [],
  );
  for (const name of names) {
    const pageId = name.replace(/\.base$/, "");
    if (pageId === name || !opening.tree().byId.has(pageId)) continue;
    await opening.pages.withPage(pageId, () => Promise.resolve());
  }
  await opening.rescan();
  await upgradeWorkspaceFormat({
    folder: opening.folder,
    pageIds: opening
      .tree()
      .items.flatMap(({ entry }) =>
        entry.kind === "page" && entry.id !== null ? [entry.id] : [],
      ),
    pages: opening.pages,
    pause: opening.pause,
  });
}
