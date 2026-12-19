import { useEffect, useState } from "react";
import type { ReactElement } from "react";
import { canEditAs, instructionsFile } from "@conotes/core";
import type {
  JoinedServer,
  ServerRules,
  ServerUpdate,
} from "@conotes/protocol";
import { readHome } from "../home/homeApi";
import { openLink } from "../home/ServerRows";
import { MenuButton } from "../menus/MenuButton";
import type { MenuItem } from "../menus/Menu";
import { useStore } from "../state/store";
import { Icon } from "../ui/icons";
import { hasTemplates } from "../workspace/pageTree";
import {
  createInstructions,
  createTemplate,
  openDialog,
} from "../workspace/actions";
import {
  useUi,
  useWorkspace,
  useWorkspaceState,
} from "../workspace/WorkspaceContext";
import type { Workspace } from "../workspace/workspace";
import { useServerRules, useServerUpdate } from "./serverUpdateApi";

function updateItems(
  workspace: Workspace,
  update: ServerUpdate | null,
  section: string,
  onNavigate: () => void,
): MenuItem[] {
  if (update === null) return [];
  const available = update.state === "available";
  return [
    {
      id: "server-update",
      label: available ? "Update available" : "Check for updates…",
      icon: "server",
      section,
      ...(available ? { detail: update.latest, unread: true } : {}),
      onSelect: () => {
        onNavigate();
        openDialog(workspace, { kind: "serverUpdate", update });
      },
    },
  ];
}

function ruleItems(
  workspace: Workspace,
  rules: ServerRules | null,
  section: string,
  onNavigate: () => void,
): MenuItem[] {
  if (rules === null) return [];
  return [
    {
      id: "server-rules",
      label: "Server settings…",
      icon: "server",
      section,
      onSelect: () => {
        onNavigate();
        openDialog(workspace, { kind: "serverRules", rules });
      },
    },
  ];
}

function accountItems(
  workspace: Workspace,
  update: ServerUpdate | null,
  rules: ServerRules | null,
  mayInvite: boolean,
  onNavigate: () => void,
): MenuItem[] {
  const { account } = workspace;
  if (account === null) return [];
  const signedInAs =
    account.session.kind === "user" ? account.session.user.email : "";
  return [
    {
      id: "new-teamspace",
      label: "New teamspace…",
      icon: "plus",
      section: "Teamspaces",
      onSelect: () => {
        onNavigate();
        openDialog(workspace, { kind: "newTeamspace" });
      },
    },
    ...(mayInvite
      ? [
          {
            id: "invite",
            label: "Invite people…",
            icon: "people" as const,
            section: "This teamspace",
            onSelect: () => {
              onNavigate();
              openDialog(workspace, { kind: "invite" });
            },
          },
        ]
      : []),
    ...ruleItems(workspace, rules, signedInAs, onNavigate),
    ...updateItems(workspace, update, signedInAs, onNavigate),
    {
      id: "sign-out",
      label: "Sign out",
      icon: "signOut",
      section: signedInAs,
      onSelect: account.signOut,
    },
  ];
}

type Joined = Extract<JoinedServer, { state: "joined" }>;

function homeItems(
  workspace: Workspace,
  servers: readonly Joined[],
): MenuItem[] {
  const { home } = workspace;
  if (home === null) return [];
  const onThisComputer = "On this computer";
  return [
    {
      id: "all-workspaces",
      label: "All workspaces…",
      icon: "list",
      section: onThisComputer,
      onSelect: () => {
        home.show("none");
      },
    },
    {
      id: "new-workspace",
      label: "New workspace…",
      icon: "plus",
      section: onThisComputer,
      onSelect: () => {
        home.show("create");
      },
    },
    {
      id: "open-folder",
      label: "Open folder…",
      icon: "folder",
      section: onThisComputer,
      onSelect: () => {
        home.show("browse");
      },
    },
    ...servers.map((server): MenuItem => ({
      id: `server-${server.address}`,
      label: server.workspaceName,
      icon: "external",
      section: new URL(server.server).host,
      onSelect: () => {
        window.open(openLink(server), "_blank", "noreferrer");
      },
    })),
  ];
}

function useJoinedServers(local: boolean): readonly Joined[] {
  const [servers, setServers] = useState<readonly Joined[]>([]);
  useEffect(() => {
    if (!local) return;
    void readHome().then((answer) => {
      if (!answer.ok) return;
      setServers(
        answer.value.servers.filter(
          (server): server is Joined =>
            server.state === "joined" && !server.here,
        ),
      );
    });
  }, [local]);
  return servers;
}

export function WorkspaceSwitcher({
  name,
  onNavigate,
}: {
  name: string;
  onNavigate: () => void;
}): ReactElement {
  const workspace = useWorkspace();
  const owner = useWorkspaceState((state) => state.access.role === "owner");
  const mayInstruct = useWorkspaceState(
    (state) =>
      canEditAs(state.access.role) && !state.entries.has(instructionsFile),
  );
  const mayAddTemplate = useWorkspaceState(
    (state) => canEditAs(state.access.role) && !hasTemplates(state),
  );
  const workspaces = useStore(
    workspace.client.workspaces,
    (list) => list ?? [],
  );
  const shared = workspaces.some(
    (item) => item.id === workspace.id && !item.private,
  );
  const switchTo =
    workspace.account?.switchTo ?? workspace.home?.switchTo ?? null;
  const local = workspace.home !== null;
  const servers = useJoinedServers(local);
  const signedIn = workspace.account?.session.kind === "user";
  const rules = useServerRules(
    signedIn,
    useUi((ui) => ui.dialog?.kind === "serverRules"),
  );
  const update = useServerUpdate(
    signedIn,
    useUi((ui) => ui.dialog?.kind === "serverUpdate"),
  );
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
    ...accountItems(workspace, update, rules, owner && shared, onNavigate),
    ...homeItems(workspace, servers),
    ...(mayAddTemplate
      ? [
          {
            id: "template",
            label: "Add a template",
            section: "This workspace",
            onSelect: () => {
              onNavigate();
              createTemplate(workspace);
            },
          },
        ]
      : []),
    ...(mayInstruct
      ? [
          {
            id: "instructions",
            label: "Add agent instructions",
            section: "This workspace",
            onSelect: () => {
              onNavigate();
              createInstructions(workspace);
            },
          },
        ]
      : []),
    {
      id: "plugins",
      label: "Plugins…",
      section: "Personal",
      onSelect: () => {
        onNavigate();
        openDialog(workspace, { kind: "plugins" });
      },
    },
    {
      id: "theme",
      label: "Theme…",
      section: "This browser",
      onSelect: () => {
        onNavigate();
        openDialog(workspace, { kind: "theme" });
      },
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
