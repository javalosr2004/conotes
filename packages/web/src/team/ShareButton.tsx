import type { ReactElement } from "react";
import { Icon } from "../ui/icons";
import { openDialog } from "../workspace/actions";
import {
  useTabs,
  useWorkspace,
  useWorkspaceState,
} from "../workspace/WorkspaceContext";
import { roleOn } from "../workspace/workspaceState";
import type { Role } from "@conotes/protocol";

export function ShareButton(): ReactElement | null {
  const workspace = useWorkspace();
  const active = useTabs((tabs) => tabs.active);
  const owner = useWorkspaceState((state) => state.access.role === "owner");
  if (workspace.account === null || !owner || active === null) return null;
  return (
    <button
      type="button"
      className="button share-button"
      aria-label="Share"
      onClick={() => {
        openDialog(workspace, { kind: "share", pageId: active });
      }}
    >
      <Icon name="share" />
      <span>Share</span>
    </button>
  );
}

const guestWords: Record<Role, string> = {
  owner: "Can edit",
  editor: "Can edit",
  commenter: "Comment only",
  viewer: "View only",
};

export function GuestBadge(): ReactElement {
  const active = useTabs((tabs) => tabs.active);
  const role = useWorkspaceState((state) =>
    active === null ? null : roleOn(state, active),
  );
  return (
    <span className="guest-badge">
      <Icon name={role === "editor" ? "edit" : "eye"} />
      {guestWords[role ?? "viewer"]}
    </span>
  );
}
