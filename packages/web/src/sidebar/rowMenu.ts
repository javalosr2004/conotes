import { canEditAs, isInstructionsPath, isTemplatePath } from "@conotes/core";
import type { TreeEntry } from "@conotes/protocol";
import type { MenuItem } from "../menus/Menu";
import {
  createPage,
  openDialog,
  saveAsTemplate,
  setFavorite,
  setRenaming,
  trashPage,
} from "../workspace/actions";
import { templatesOf } from "../workspace/pageTree";
import type { TreeSource } from "../workspace/pageTree";
import { useWorkspace, useWorkspaceState } from "../workspace/WorkspaceContext";
import { roleAtEntry } from "../workspace/workspaceState";

export function offersTemplates(tree: TreeSource, entry: TreeEntry): boolean {
  return !isTemplatePath(entry.path) && templatesOf(tree).length > 0;
}

export function useRowMenuItems(
  entry: TreeEntry | null,
  onFromTemplate: () => void,
): readonly MenuItem[] {
  const workspace = useWorkspace();
  const favorites = useWorkspaceState((state) => state.favorites);
  const mayAddTemplates = useWorkspaceState((state) =>
    canEditAs(state.access.role),
  );
  const editable = useWorkspaceState(
    (state) => entry !== null && canEditAs(roleAtEntry(state, entry)),
  );
  const fromTemplate = useWorkspaceState(
    (state) => entry !== null && offersTemplates(state, entry),
  );
  if (entry === null) return [];
  const favorite = entry.id !== null && favorites.includes(entry.id);
  const isPage = entry.kind === "page";
  const editablePage = isPage && editable;
  return [
    {
      id: "new",
      label: "New page inside",
      icon: "plus",
      disabled: !editablePage,
      onSelect: () => {
        createPage(workspace, entry);
      },
    },
    ...(fromTemplate
      ? [
          {
            id: "new-from-template",
            label: "New from template…",
            icon: "template" as const,
            disabled: !editablePage,
            onSelect: onFromTemplate,
          },
        ]
      : []),
    {
      id: "rename",
      label: "Rename",
      icon: "text",
      disabled: !editablePage || isInstructionsPath(entry.path),
      onSelect: () => {
        setRenaming(workspace, entry.path);
      },
    },
    {
      id: "favorite",
      label: favorite ? "Remove from favorites" : "Add to favorites",
      icon: "star",
      disabled: !isPage,
      onSelect: () => {
        setFavorite(workspace, entry, !favorite);
      },
    },
    {
      id: "template",
      label: "Save as template",
      icon: "template",
      disabled:
        !isPage ||
        entry.id === null ||
        !mayAddTemplates ||
        isTemplatePath(entry.path),
      onSelect: () => {
        saveAsTemplate(workspace, entry);
      },
    },
    {
      id: "move",
      label: "Move to…",
      icon: "move",
      disabled: !editable,
      onSelect: () => {
        openDialog(workspace, { kind: "move", path: entry.path });
      },
    },
    {
      id: "trash",
      label: "Move to trash",
      icon: "trash",
      danger: true,
      disabled: !editable,
      onSelect: () => {
        trashPage(workspace, entry);
      },
    },
  ];
}
