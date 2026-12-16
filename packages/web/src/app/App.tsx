import type { ReactElement } from "react";
import { Logo } from "../brand/Logo";
import type { SocketClient } from "../connection/socketClient";
import { Shell } from "../shell/Shell";
import { useStore } from "../state/store";
import { WorkingDots } from "../ui/WorkingDots";
import { WorkspaceProvider } from "../workspace/WorkspaceProvider";

export function App({ client }: { client: SocketClient }): ReactElement {
  const workspaceId = useStore(
    client.workspaces,
    (list) => list?.[0]?.id ?? null,
  );

  if (workspaceId === null) {
    return (
      <div className="starting" role="status" aria-label="Connecting">
        <Logo size={40} />
        <WorkingDots />
      </div>
    );
  }
  return (
    <WorkspaceProvider
      key={workspaceId}
      workspaceId={workspaceId}
      client={client}
    >
      <Shell />
    </WorkspaceProvider>
  );
}
