import { createContext, useContext } from "react";
import type { TreeEntry } from "@conotes/protocol";
import type { PageState } from "../page/pageState";
import { useStore } from "../state/store";
import type { Store } from "../state/store";
import type { TabsState } from "../tabs/tabsState";
import type { Workspace } from "./workspace";
import type { WorkspaceState } from "./workspaceState";
import type { WorkspaceUi } from "./workspaceUi";

export const WorkspaceContext = createContext<Workspace | null>(null);

export function useWorkspace(): Workspace {
  const workspace = useContext(WorkspaceContext);
  if (workspace === null) throw new Error("No workspace is open");
  return workspace;
}

export function useWorkspaceState<Selected>(
  select: (state: WorkspaceState) => Selected,
): Selected {
  return useStore(useWorkspace().state, select);
}

export function useTabs<Selected>(
  select: (state: TabsState) => Selected,
): Selected {
  return useStore(useWorkspace().tabs, select);
}

export function useUi<Selected>(
  select: (ui: WorkspaceUi) => Selected,
): Selected {
  return useStore(useWorkspace().ui, select);
}

export function useTree(): WorkspaceState {
  return useWorkspaceState((state) => state);
}

export function useEntryById(id: string | null): TreeEntry | undefined {
  const entries = useWorkspaceState((state) => state.entries);
  if (id === null) return undefined;
  for (const entry of entries.values()) if (entry.id === id) return entry;
  return undefined;
}

export function usePageStore(pageId: string): Store<PageState> | undefined {
  const workspace = useWorkspace();
  return useStore(workspace.pages.sessions, (sessions) => sessions.get(pageId));
}
