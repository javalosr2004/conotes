import type { SocketClient } from "../connection/socketClient";
import { linkedFileUrl, linkedPath } from "../files/fileUrl";
import { mountEditor } from "../page/editorBoundary";
import type { MountEditor } from "../page/editorBoundary";
import { createPageSessions } from "../page/pageSessions";
import type { PageSessions } from "../page/pageSessions";
import { createStore } from "../state/store";
import type { Store } from "../state/store";
import { noTabs } from "../tabs/tabsState";
import type { TabsState } from "../tabs/tabsState";
import { openEntry, renamePage } from "./actions";
import { entryById, folderOf } from "./pageTree";
import { emptyWorkspace } from "./workspaceState";
import type { WorkspaceState } from "./workspaceState";
import { initialUi } from "./workspaceUi";
import type { WorkspaceUi } from "./workspaceUi";

export interface Workspace {
  id: string;
  client: SocketClient;
  state: Store<WorkspaceState>;
  tabs: Store<TabsState>;
  ui: Store<WorkspaceUi>;
  pages: PageSessions;
}

const warmPages = 4;

export function createWorkspace(
  id: string,
  client: SocketClient,
  mount: MountEditor = mountEditor,
): Workspace {
  const state = createStore(emptyWorkspace);
  const entryOf = (pageId: string) => entryById(state.get(), pageId);
  const folderOfPage = (pageId: string): string =>
    folderOf(entryOf(pageId)?.path ?? "");
  const workspace: Workspace = {
    id,
    client,
    state,
    tabs: createStore(noTabs),
    ui: createStore(initialUi),
    pages: createPageSessions(
      client,
      {
        titleOf: (pageId) => entryOf(pageId)?.title ?? "Untitled",
        rename: (pageId, title) => {
          const entry = entryOf(pageId);
          if (entry !== undefined) renamePage(workspace, entry, title);
        },
        fileUrl: (pageId, href) => linkedFileUrl(folderOfPage(pageId), href),
        openLink: (pageId, href) => {
          const path = linkedPath(folderOfPage(pageId), href);
          const entries = state.get().entries;
          const entry =
            path === null
              ? undefined
              : (entries.get(path) ?? entries.get(path.replace(/\.md$/, "")));
          if (entry !== undefined) openEntry(workspace, entry);
          else window.open(href, "_blank", "noopener,noreferrer");
        },
      },
      mount,
      warmPages,
    ),
  };
  return workspace;
}
