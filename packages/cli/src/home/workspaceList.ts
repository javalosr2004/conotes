import { join } from "node:path";
import { workspacesFileSchema } from "@conotes/protocol";
import type { WorkspacesFile } from "@conotes/protocol";
import { changeOwnerOnly, conotesHome, readOwnerOnly } from "@conotes/runtime";

export type ListedWorkspace = WorkspacesFile["workspaces"][number];

function listPath(home: string): string {
  return join(conotesHome(home), "workspaces.json");
}

export class WorkspaceList {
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
    return this.change((items) => [
      { ...workspace, openedAt: new Date().toISOString() },
      ...items.filter(
        (item) => item.id !== workspace.id && item.folder !== workspace.folder,
      ),
    ]);
  }

  forget(workspaceId: string): Promise<void> {
    return this.change((items) =>
      items.filter((item) => item.id !== workspaceId),
    );
  }

  private async change(
    update: (items: readonly ListedWorkspace[]) => ListedWorkspace[],
  ): Promise<void> {
    this.items = await changeOwnerOnly(
      listPath(this.home),
      workspacesFileSchema,
      (current) => {
        const file: WorkspacesFile = {
          workspaces: update(current?.workspaces ?? this.items),
        };
        return { file, result: file.workspaces };
      },
    );
  }
}
