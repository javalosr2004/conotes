import "./side.css";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from "react";
import type { KeyboardEvent, ReactElement, ReactNode } from "react";
import { ChatPanel } from "../chat/ChatPanel";
import { CommentsPanel } from "../comments/CommentsPanel";
import { isResolved } from "../comments/commentsState";
import { useNarrowScreen } from "../shell/useNarrowScreen";
import { Icon } from "../ui/icons";
import {
  usePageSession,
  useTabs,
  useWorkspace,
} from "../workspace/WorkspaceContext";
import { showTab } from "./panelState";
import type { SideTab } from "./panelState";
import { useSide } from "./useSide";

const noSubscription = (): (() => void) => () => undefined;

function useOpenThreads(): number {
  const active = useTabs((tabs) => tabs.active);
  const session = usePageSession(active ?? "");
  return useSyncExternalStore(
    session?.state.subscribe ?? noSubscription,
    () => {
      const comments = session?.state.get().comments;
      if (comments === undefined) return 0;
      return (comments.threads ?? []).filter(
        (thread) => !isResolved(comments, thread),
      ).length;
    },
  );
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
    if (element !== null && !element.open) element.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="side-sheet"
      aria-label="Agents and comments"
      onClose={onClose}
    >
      {children}
    </dialog>
  );
}

const tabs: { tab: SideTab; label: string }[] = [
  { tab: "chat", label: "Chat" },
  { tab: "comments", label: "Comments" },
];

export function SidePanel(): ReactElement | null {
  const workspace = useWorkspace();
  const narrow = useNarrowScreen();
  const guest = workspace.account?.session.kind === "guest";
  const chosen = useSide((panel) => panel.open);
  const open = guest && chosen !== null ? "comments" : chosen;
  const shownTabs = guest ? tabs.filter(({ tab }) => tab === "comments") : tabs;
  const active = useTabs((tabs) => tabs.active);
  const threads = useOpenThreads();
  const shownPage = useRef(active);

  useEffect(() => {
    if (shownPage.current === active) return;
    shownPage.current = active;
    if (narrow) workspace.side.update((panel) => ({ ...panel, open: null }));
  }, [active, narrow, workspace]);

  if (open === null) return null;
  const close = (): void => {
    workspace.side.update((panel) => ({ ...panel, open: null }));
  };
  const choose = (tab: SideTab): void => {
    workspace.side.update((panel) => showTab(panel, tab));
  };
  const onTabKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    if (guest) return;
    event.preventDefault();
    const next = open === "chat" ? "comments" : "chat";
    choose(next);
    event.currentTarget
      .querySelector<HTMLElement>(`#side-tab-${next}`)
      ?.focus();
  };

  const body = (
    <>
      <div className="side-head">
        <div
          className="side-tabs"
          role="tablist"
          aria-label="Side panel"
          onKeyDown={onTabKey}
        >
          {shownTabs.map(({ tab, label }) => (
            <button
              key={tab}
              id={`side-tab-${tab}`}
              type="button"
              role="tab"
              className="side-tab"
              aria-selected={open === tab}
              aria-controls="side-body"
              tabIndex={open === tab ? 0 : -1}
              onClick={() => {
                choose(tab);
              }}
            >
              {label}
              {tab === "comments" && threads > 0 && (
                <span className="side-count">{threads}</span>
              )}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="button icon"
          aria-label="Close panel"
          title="Close"
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </div>
      <div
        id="side-body"
        className="side-body"
        role="tabpanel"
        aria-labelledby={`side-tab-${open}`}
      >
        {open === "chat" ? <ChatPanel /> : <CommentsPanel />}
      </div>
    </>
  );

  if (narrow) return <SideSheet onClose={close}>{body}</SideSheet>;
  return (
    <aside className="side-panel" aria-label="Agents and comments">
      {body}
    </aside>
  );
}
