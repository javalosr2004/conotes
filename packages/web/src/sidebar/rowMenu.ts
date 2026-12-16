import type { TreeEntry } from "@conotes/protocol";
import type { MenuItem } from "../menus/Menu";
import {
  createPage,
  openDialog,
  setFavorite,
  setRenaming,
  trashPage,
} from "../workspace/actions";
import { useWorkspace, useWorkspaceState } from "../workspace/WorkspaceContext";

export function useRowMenuItems(entry: TreeEntry | null): readonly MenuItem[] {
  const workspace = useWorkspace();
  const favorites = useWorkspaceState((state) => state.favorites);
  if (entry === null) return [];
  const favorite = entry.id !== null && favorites.includes(entry.id);
  const isPage = entry.kind === "page";
  return [
    {
      id: "new",
      label: "New page inside",
      icon: "plus",
      disabled: !isPage,
      onSelect: () => {
        createPage(workspace, entry);
      },
    },
    {
      id: "rename",
      label: "Rename",
      icon: "text",
      disabled: !isPage,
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
      id: "move",
      label: "Move to…",
      icon: "chevron",
      onSelect: () => {
        openDialog(workspace, { kind: "move", path: entry.path });
      },
    },
    {
      id: "trash",
      label: "Move to trash",
      icon: "trash",
      danger: true,
      onSelect: () => {
        trashPage(workspace, entry);
      },
    },
  ];
}
