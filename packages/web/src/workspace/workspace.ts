import { agentName } from "../agents/agentChoice";
import { createAgents } from "../agents/agents";
import type { Agents } from "../agents/agents";
import { createJobs } from "../jobs/jobs";
import type { Jobs } from "../jobs/jobs";
import { canEditAs, wikiTarget } from "@conotes/core";
import type { Session } from "@conotes/protocol";
import type { HomeOpen } from "../home/Home";
import type { SocketClient } from "../connection/socketClient";
import { linkedPath, workspaceFileUrl } from "../files/fileUrl";
import { remoteImagesFor } from "../files/remoteImages";
import { mountEditor } from "../page/editorBoundary";
import type { MountEditor } from "../page/editorBoundary";
import { createPageSessions } from "../page/pageSessions";
import type { PageSessions } from "../page/pageSessions";
import type { TurnLabel } from "../page/pageSession";
import { showCard } from "../comments/commentActions";
import { closedPanel } from "../side/panelState";
import type { SidePanel } from "../side/panelState";
import { emptyInbox } from "../inbox/inboxState";
import type { InboxState } from "../inbox/inboxState";
import { createStore } from "../state/store";
import type { Store } from "../state/store";
import { noTabs } from "../tabs/tabsState";
import type { TabsState } from "../tabs/tabsState";
import { openEntry, renamePage } from "./actions";
import { entryById, folderOf } from "./pageTree";
import { emptyWorkspace, roleOn } from "./workspaceState";
import type { WorkspaceState } from "./workspaceState";
import { openWikiLink, wikiEntry } from "./wikiLinks";
import { initialUi } from "./workspaceUi";
import type { WorkspaceUi } from "./workspaceUi";

export interface Place {
  pageRoot: string;
  filesRoot: string;
  startPage: string | null;
}

export interface Account {
  session: Extract<Session, { kind: "user" | "guest" }>;
  switchTo: (workspaceId: string) => void;
  signOut: () => void;
}

export interface HomeLink {
  switchTo: (workspaceId: string) => void;
  show: (open: HomeOpen) => void;
}

export interface Where {
  place: Place;
  account: Account | null;
  home: HomeLink | null;
}

export interface Workspace {
  id: string;
  client: SocketClient;
  place: Place;
  account: Account | null;
  home: HomeLink | null;
  state: Store<WorkspaceState>;
  tabs: Store<TabsState>;
  ui: Store<WorkspaceUi>;
  side: Store<SidePanel>;
  agents: Agents;
  jobs: Jobs;
  inbox: Store<InboxState>;
  pages: PageSessions;
}

const warmPages = 4;

export function createWorkspace(
  id: string,
  client: SocketClient,
  where: Where,
  mount: MountEditor = mountEditor,
): Workspace {
  const state = createStore(emptyWorkspace);
  const agents = createAgents({
    send: client.send,
    newId: () => crypto.randomUUID(),
  });
  const side = createStore(closedPanel);
  const describeTurn = (turnId: string): TurnLabel | null => {
    const current = agents.state.get();
    for (const chat of current.open.values()) {
      const turn = chat.turns.find((item) => item.turnId === turnId);
      if (turn !== undefined) {
        return {
          agent: agentName(current.runtimes, turn.agent),
          chat: chat.title || null,
        };
      }
    }
    return null;
  };
  const entryOf = (pageId: string) => entryById(state.get(), pageId);
  const folderOfPage = (pageId: string): string =>
    folderOf(entryOf(pageId)?.path ?? "");
  const linkedEntry = (pageId: string, href: string) => {
    const path = linkedPath(folderOfPage(pageId), href);
    const entries = state.get().entries;
    return path === null
      ? undefined
      : (entries.get(path) ?? entries.get(path.replace(/\.md$/, "")));
  };
  const watchLinked = <T>(read: () => T, show: (value: T) => void) => {
    let shown = read();
    show(shown);
    return state.subscribe(() => {
      const next = read();
      if (next === shown) return;
      shown = next;
      show(next);
    });
  };
  const linkedUrl = (pageId: string, href: string): string => {
    const target = wikiTarget(href);
    if (target !== null) {
      const entry = wikiEntry(workspace, entryOf(pageId)?.path ?? "", target);
      return entry
        ? workspaceFileUrl(where.place.filesRoot, entry.path, entry.version)
        : "";
    }
    const path = linkedPath(folderOfPage(pageId), href);
    if (path === null) return href;
    const version = state.get().entries.get(path)?.version;
    return workspaceFileUrl(where.place.filesRoot, path, version);
  };
  const workspace: Workspace = {
    id,
    client,
    place: where.place,
    account: where.account,
    home: where.home,
    state,
    tabs: createStore(noTabs),
    ui: createStore(initialUi),
    side,
    agents,
    jobs: createJobs({ send: client.send, newId: () => crypto.randomUUID() }),
    inbox: createStore(emptyInbox),
    pages: createPageSessions(
      client,
      {
        titleOf: (pageId) => entryOf(pageId)?.title ?? "Untitled",
        rename: (pageId, title) => {
          const entry = entryOf(pageId);
          if (entry !== undefined) renamePage(workspace, entry, title);
        },
        watchFileUrl: (pageId, href, show) => {
          const read = () => linkedUrl(pageId, href);
          const stop = watchLinked(read, show);
          if (wikiTarget(href) === null) return stop;
          let active = workspace.tabs.get().active;
          const unsubscribe = workspace.tabs.subscribe(() => {
            const previous = active;
            active = workspace.tabs.get().active;
            if (previous !== active && active === pageId) {
              const url = read();
              if (/\.md(?:\?|$)/i.test(url)) show(url);
            }
          });
          return () => {
            stop();
            unsubscribe();
          };
        },
        remoteImages: remoteImagesFor(id),
        readOnly: (pageId) => !canEditAs(roleOn(state.get(), pageId)),
        watchPageIcon: (pageId, href, show) =>
          watchLinked(() => linkedEntry(pageId, href)?.icon ?? null, show),
        openLink: (pageId, href) => {
          if (href.startsWith("mention:")) return;
          if (openWikiLink(workspace, entryOf(pageId)?.path ?? "", href))
            return;
          const entry = linkedEntry(pageId, href);
          if (entry !== undefined) openEntry(workspace, entry);
          else window.open(href, "_blank", "noopener,noreferrer");
        },
        describeTurn,
        showThread: (pageId, threadId) => {
          const session = workspace.pages.sessions.get().get(pageId);
          if (session !== undefined) {
            showCard(session, { kind: "thread", threadId });
          }
        },
      },
      mount,
      warmPages,
    ),
  };
  return workspace;
}
