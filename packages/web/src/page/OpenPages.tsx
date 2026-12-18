import type { ReactElement } from "react";
import { canEditAs } from "@conotes/core";
import { useStore } from "../state/store";
import { Icon } from "../ui/icons";
import { NewPageButton } from "../sidebar/NewPageButton";
import { useTabs, useWorkspace } from "../workspace/WorkspaceContext";
import { PageView } from "./PageView";

export function OpenPages(): ReactElement {
  const workspace = useWorkspace();
  const sessions = useStore(workspace.pages.sessions, (all) => all);
  const open = useTabs((tabs) => tabs.open);
  const active = useTabs((tabs) => tabs.active);
  const joined = useStore(workspace.state, (state) => state.joined);
  const canCreate = useStore(workspace.state, (state) =>
    canEditAs(state.access.role),
  );

  if (active === null) {
    return (
      <div className="no-page">
        {joined && (
          <>
            <h1 className="no-page-title">No page open</h1>
            {canCreate && (
              <NewPageButton className="button" showLabel>
                <Icon name="plus" />
                New page
              </NewPageButton>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <>
      {open.map((pageId) => {
        const session = sessions.get(pageId);
        return session === undefined ? null : (
          <PageView key={pageId} session={session} active={pageId === active} />
        );
      })}
    </>
  );
}
