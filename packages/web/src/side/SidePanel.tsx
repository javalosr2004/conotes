import "./side.css";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { ReactElement, ReactNode } from "react";
import { ChatPanel } from "../chat/ChatPanel";
import { useNarrowScreen } from "../shell/useNarrowScreen";
import { Icon } from "../ui/icons";
import { useTabs, useWorkspace } from "../workspace/WorkspaceContext";
import { showJobs } from "./panelState";
import { useSide } from "./useSide";

function SideSheet({
  onClose,
  children,
}: {
  onClose: () => void;
  children: ReactNode;
}): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element !== null && !element.open) element.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="side-sheet"
      aria-label="Chat"
      onClose={onClose}
    >
      {children}
    </dialog>
  );
}

export function SidePanel(): ReactElement | null {
  const workspace = useWorkspace();
  const narrow = useNarrowScreen();
  const guest = workspace.account?.session.kind === "guest";
  const open = useSide((panel) => panel.open) && !guest;
  const tab = useSide((panel) => panel.tab);
  const active = useTabs((tabs) => tabs.active);
  const shownPage = useRef(active);

  useEffect(() => {
    if (shownPage.current === active) return;
    shownPage.current = active;
    if (narrow) workspace.side.update((panel) => ({ ...panel, open: false }));
  }, [active, narrow, workspace]);

  if (!open) return null;
  const close = (): void => {
    workspace.side.update((panel) => ({ ...panel, open: false }));
  };

  const body = (
    <>
      <div className="side-head">
        <div className="side-tabs" role="group" aria-label="Show">
          <button
            type="button"
            className="button side-tab"
            aria-pressed={tab === "chats"}
            onClick={() => {
              workspace.side.update((panel) => ({
                ...panel,
                tab: "chats",
                jobForm: null,
              }));
            }}
          >
            <Icon name="chat" />
            Chats
          </button>
          <button
            type="button"
            className="button side-tab"
            aria-pressed={tab === "jobs"}
            onClick={() => {
              workspace.side.update(showJobs);
            }}
          >
            <Icon name="clock" />
            Jobs
          </button>
        </div>
        <button
          type="button"
          className="button icon"
          aria-label="Close chat"
          title="Close"
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="side-body">
        <ChatPanel />
      </div>
    </>
  );

  if (narrow) return <SideSheet onClose={close}>{body}</SideSheet>;
  return (
    <aside className="side-panel" aria-label="Chat">
      {body}
    </aside>
  );
}
