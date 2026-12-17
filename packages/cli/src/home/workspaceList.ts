import { join } from "node:path";
import { workspacesFileSchema } from "@conotes/protocol";
import type { WorkspacesFile } from "@conotes/protocol";
import { conotesHome, readOwnerOnly, writeOwnerOnly } from "@conotes/runtime";

export type ListedWorkspace = WorkspacesFile["workspaces"][number];

function listPath(home: string): string {
  return join(conotesHome(home), "workspaces.json");
}

export class WorkspaceList {
  private writing: Promise<void> = Promise.resolve();

  private constructor(
    private readonly home: string,
    private items: readonly ListedWorkspace[],
  ) {}

  static async load(home: string): Promise<WorkspaceList> {
    const file = await readOwnerOnly(listPath(home), workspacesFileSchema);
    return new WorkspaceList(home, file?.workspaces ?? []);
  }

  all(): readonly ListedWorkspace[] {
    return this.items;
  }

  byId(workspaceId: string): ListedWorkspace | null {
    return this.items.find((item) => item.id === workspaceId) ?? null;
  }

  remember(workspace: Omit<ListedWorkspace, "openedAt">): Promise<void> {
    this.items = [
      { ...workspace, openedAt: new Date().toISOString() },
      ...this.items.filter(
        (item) => item.id !== workspace.id && item.folder !== workspace.folder,
      ),
    ];
    return this.save();
  }

  forget(workspaceId: string): Promise<void> {
    this.items = this.items.filter((item) => item.id !== workspaceId);
    return this.save();
  }

  private save(): Promise<void> {
    const file: WorkspacesFile = { workspaces: [...this.items] };
    this.writing = this.writing
      .catch(() => undefined)
      .then(() => writeOwnerOnly(this.home, listPath(this.home), file));
    return this.writing;
  }
}
