import type { ReactElement } from "react";
import { MenuButton } from "../menus/MenuButton";
import type { MenuItem } from "../menus/Menu";
import { useStore } from "../state/store";
import { Icon } from "../ui/icons";
import { openDialog } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";
import type { Account } from "../workspace/workspace";

export function WorkspaceSwitcher({
  account,
  name,
}: {
  account: Account;
  name: string;
}): ReactElement {
  const workspace = useWorkspace();
  const workspaces = useStore(
    workspace.client.workspaces,
    (list) => list ?? [],
  );
  const signedInAs =
    account.session.kind === "user" ? account.session.user.email : "";
  const items: MenuItem[] = [
    ...[...workspaces]
      .sort((a, b) => Number(b.private) - Number(a.private))
      .map((item): MenuItem => ({
        id: item.id,
        label: item.name,
        icon: item.private ? "lock" : "people",
        ...(item.private ? {} : { section: "Teamspaces" }),
        checked: item.id === workspace.id,
        onSelect: () => {
          if (item.id !== workspace.id) account.switchTo(item.id);
        },
      })),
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
