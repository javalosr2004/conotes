import type { ReactElement } from "react";
import { Icon } from "../ui/icons";
import { openDialog } from "../workspace/actions";
import {
  useTabs,
  useWorkspace,
  useWorkspaceState,
} from "../workspace/WorkspaceContext";
import { roleOn } from "../workspace/workspaceState";
import { roleLabels } from "./roleWords";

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

export function GuestBadge(): ReactElement {
  const active = useTabs((tabs) => tabs.active);
  const role = useWorkspaceState((state) =>
    active === null ? null : roleOn(state, active),
  );
  return (
    <span className="guest-badge">
      <Icon name={role === "editor" ? "edit" : "eye"} />
      {role === null ? "Guest" : roleLabels[role]}
    </span>
  );
}
