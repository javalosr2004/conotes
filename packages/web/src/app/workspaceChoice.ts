import type { Session } from "@conotes/protocol";
import type { WorkspaceSummary } from "../connection/socketClient";

export function chooseWorkspace(
  workspaces: readonly WorkspaceSummary[],
  session: Session,
  wanted: readonly (string | null)[],
): WorkspaceSummary | null {
  if (session.kind === "guest") {
    return workspaces.find((item) => item.id === session.workspaceId) ?? null;
  }
  if (session.kind === "local") {
    return workspaces.find((item) => item.id === wanted[0]) ?? null;
  }
  for (const id of wanted) {
    const found = workspaces.find((item) => item.id === id);
    if (found !== undefined) return found;
  }
  return workspaces[0] ?? null;
}
