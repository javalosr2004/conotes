import type { ReactElement } from "react";
import { Icon } from "../ui/icons";
import { createPage } from "../workspace/actions";
import { useStore } from "../state/store";
import { useTabs, useWorkspace } from "../workspace/WorkspaceContext";
import { PageView } from "./PageView";

export function OpenPages(): ReactElement {
  const workspace = useWorkspace();
  const sessions = useStore(workspace.pages.sessions, (all) => all);
  const open = useTabs((tabs) => tabs.open);
  const active = useTabs((tabs) => tabs.active);
  const joined = useStore(workspace.state, (state) => state.joined);

  if (active === null) {
    return (
      <div className="no-page">
        {joined && (
          <button
            type="button"
            className="button"
            onClick={() => {
              createPage(workspace, null);
            }}
          >
            <Icon name="plus" />
            New page
          </button>
        )}
      </div>
    );
  }

  return (
    <>
      {open.map((pageId) => {
        const store = sessions.get(pageId);
        return store === undefined ? null : (
          <PageView
            key={pageId}
            pageId={pageId}
            store={store}
            active={pageId === active}
          />
        );
      })}
    </>
  );
}
