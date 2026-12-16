import "./tabs.css";
import type { ReactElement } from "react";
import { Icon } from "../ui/icons";
import { closePage, openPageById } from "../workspace/actions";
import {
  useEntryById,
  useTabs,
  useWorkspace,
} from "../workspace/WorkspaceContext";

function Tab({
  pageId,
  active,
}: {
  pageId: string;
  active: boolean;
}): ReactElement {
  const workspace = useWorkspace();
  const title = useEntryById(pageId)?.title ?? "Untitled";
  return (
    <li className="tab" data-active={active}>
      <button
        type="button"
        className="tab-name"
        aria-current={active ? "page" : undefined}
        title={title}
        onClick={() => {
          openPageById(workspace, pageId);
        }}
        onAuxClick={(event) => {
          if (event.button === 1) closePage(workspace, pageId);
        }}
      >
        <span>{title}</span>
      </button>
      <button
        type="button"
        className="tab-close"
        aria-label={`Close ${title}`}
        onClick={() => {
          closePage(workspace, pageId);
        }}
      >
        <Icon name="close" />
      </button>
    </li>
  );
}

export function TabBar(): ReactElement {
  const open = useTabs((tabs) => tabs.open);
  const active = useTabs((tabs) => tabs.active);
  return (
    <nav className="tabs" aria-label="Open pages">
      <ul>
        {open.map((pageId) => (
          <Tab key={pageId} pageId={pageId} active={pageId === active} />
        ))}
      </ul>
    </nav>
  );
}
