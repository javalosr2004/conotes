import { artifactsShownInline } from "@conotes/core";
import { workspaceFileSchema, workspaceFormatVersion } from "@conotes/protocol";
import { readTextOrNull, writeAtomically } from "../disk/files";
import type { WritePause } from "../disk/writePause";
import type { LivePages } from "../sync/livePages";
import { serverAuthor } from "../sync/pageFiles";
import { statePath } from "./workspaceFolder";

export interface UpgradedWorkspace {
  folder: string;
  pageIds: readonly string[];
  pages: LivePages;
  pause: WritePause;
}

export async function upgradeWorkspaceFormat(
  workspace: UpgradedWorkspace,
): Promise<void> {
  const path = statePath(workspace.folder, "workspace.json");
  const text = await readTextOrNull(path);
  if (text === null) return;
  const stored = workspaceFileSchema.parse(JSON.parse(text));
  if (stored.formatVersion >= workspaceFormatVersion) return;
  for (const pageId of workspace.pageIds) {
    await workspace.pages.applyAs(pageId, serverAuthor, (page) =>
      artifactsShownInline(page.doc),
    );
  }
  const upgraded = { ...stored, formatVersion: workspaceFormatVersion };
  await workspace.pause.during(() =>
    writeAtomically(
      statePath(workspace.folder, "tmp"),
      path,
      `${JSON.stringify(upgraded, null, 2)}\n`,
    ),
  );
}
