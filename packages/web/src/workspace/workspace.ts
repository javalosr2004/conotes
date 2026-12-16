import type { SocketClient } from "../connection/socketClient";
import { createPageSessions } from "../page/pageSessions";
import type { PageSessions } from "../page/pageSessions";
import { createStore } from "../state/store";
import type { Store } from "../state/store";
import { noTabs } from "../tabs/tabsState";
import type { TabsState } from "../tabs/tabsState";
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

export function createWorkspace(id: string, client: SocketClient): Workspace {
  return {
    id,
    client,
    state: createStore(emptyWorkspace),
    tabs: createStore(noTabs),
    ui: createStore(initialUi),
    pages: createPageSessions(client, warmPages),
  };
}
