import "./side.css";
import { useEffect, useLayoutEffect, useRef } from "react";
import type { ReactElement, ReactNode } from "react";
import { JobForm } from "../jobs/JobForm";
import { useSide } from "./useSide";
import { useNarrowScreen } from "../shell/useNarrowScreen";
import { Icon, commandIcon } from "../ui/icons";
import { useTabs, useWorkspace } from "../workspace/WorkspaceContext";
import { useStore } from "../state/store";
import type { Panel } from "../app/api";
export function MountedPanel({ panel }: { panel: Panel }): ReactElement {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    try {
      const cleanup = panel.mount(element);
      return () => {
        try {
          if (typeof cleanup === "function") cleanup();
        } catch (error) {
          element.textContent = String(error);
        } finally {
          element.replaceChildren();
        }
      };
    } catch (error) {
      element.textContent = String(error);
    }
  }, [panel]);
  return <div className="mounted-panel" ref={host} />;
}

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
    if (element === null || element.open) return;
    element.showModal();
    element.querySelector("button")?.focus();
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
  const jobForm = useSide((panel) => panel.jobForm);
  const panels = useStore(workspace.runtime.panels, (value) => value);
  const selected = panels.find((item) => item.id === tab);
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
          {panels.map((item) => (
            <button
              key={item.id}
              type="button"
              className="button side-tab"
              aria-pressed={tab === item.id}
              onClick={() => {
                workspace.runtime.app.ui.openPanel(item.id);
              }}
            >
              <Icon name={commandIcon(item.icon)} />
              {item.name}
            </button>
          ))}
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
        {jobForm ? (
          <JobForm jobId={jobForm.jobId} />
        ) : selected && "mount" in selected ? (
          <MountedPanel key={tab} panel={selected} />
        ) : (
          selected && <selected.Component />
        )}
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
