import type { ReactElement } from "react";
import { useStore } from "../state/store";
import { WorkingDots } from "../ui/WorkingDots";
import { useWorkspace } from "../workspace/WorkspaceContext";

export function ConnectionStatus(): ReactElement | null {
  const status = useStore(useWorkspace().client.status, (current) => current);
  if (status === "open") return null;
  return (
    <p className="connection-status" role="status">
      <WorkingDots />
      Reconnecting
    </p>
  );
}
