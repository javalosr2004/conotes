import type { ReactElement } from "react";
import { MenuButton } from "../menus/MenuButton";
import type { MenuItem } from "../menus/Menu";
import { useStore } from "../state/store";
import { Icon } from "../ui/icons";
import { openDialog } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";
import type { Workspace } from "../workspace/workspace";

function accountItems(workspace: Workspace): MenuItem[] {
  const { account } = workspace;
  if (account === null) return [];
  const signedInAs =
    account.session.kind === "user" ? account.session.user.email : "";
  return [
    {
      id: "new-teamspace",
      label: "New teamspace…",
      icon: "plus",
      section: signedInAs,
      onSelect: () => {
        openDialog(workspace, { kind: "newTeamspace" });
      },
    },
    {
      id: "sign-out",
      label: "Sign out",
      icon: "signOut",
      section: signedInAs,
      onSelect: account.signOut,
    },
  ];
}

function homeItems(workspace: Workspace): MenuItem[] {
  const { home } = workspace;
  if (home === null) return [];
  return [
    {
      id: "all-workspaces",
      label: "All workspaces…",
      icon: "list",
      section: "On this computer",
      onSelect: home.showAll,
    },
  ];
}

export function WorkspaceSwitcher({ name }: { name: string }): ReactElement {
  const workspace = useWorkspace();
  const workspaces = useStore(
    workspace.client.workspaces,
    (list) => list ?? [],
  );
  const switchTo =
    workspace.account?.switchTo ?? workspace.home?.switchTo ?? null;
  const local = workspace.home !== null;
  const items: MenuItem[] = [
    ...[...workspaces]
      .sort((a, b) => Number(b.private) - Number(a.private))
      .map((item): MenuItem => ({
        id: item.id,
        label: item.name,
        ...(local ? {} : { icon: item.private ? "lock" : "people" }),
        ...(local
          ? { section: "On this computer" }
          : item.private
            ? {}
            : { section: "Teamspaces" }),
        checked: item.id === workspace.id,
        onSelect: () => {
          if (item.id !== workspace.id) switchTo?.(item.id);
        },
      })),
    ...accountItems(workspace),
    ...homeItems(workspace),
  ];
  return (
    <MenuButton
      label={`Workspace: ${name}. Switch workspace`}
      menuLabel="Workspaces"
      className="button workspace-switcher"
      items={items}
    >
      <span className="workspace-name">{name}</span>
      <Icon name="down" />
    </MenuButton>
  );
}
