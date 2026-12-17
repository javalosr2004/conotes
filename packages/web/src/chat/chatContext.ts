import { chatContextSchema } from "@conotes/protocol";
import type { AgentChoice, ChatContext } from "@conotes/protocol";
import { useSyncExternalStore } from "react";
import type { PageSession } from "../page/pageSession";
import { showChat } from "../side/panelState";
import type { Workspace } from "../workspace/workspace";
import {
  usePageSession,
  useTabs,
  useWorkspace,
} from "../workspace/WorkspaceContext";

function contextOf(session: PageSession | undefined): ChatContext | null {
  if (session === undefined) return null;
  const editor = session.state.get().editor;
  return {
    pageId: session.pageId,
    selection: editor?.selectionAnchor() ?? null,
  };
}

export function currentContext(workspace: Workspace): ChatContext | null {
  const active = workspace.tabs.get().active;
  if (active === null) return null;
  return contextOf(workspace.pages.sessions.get().get(active));
}

const nothing = (): (() => void) => () => undefined;

export function useChatContext(): ChatContext | null {
  const active = useTabs((tabs) => tabs.active);
  const session = usePageSession(active ?? "");
  const key = useSyncExternalStore(session?.state.subscribe ?? nothing, () =>
    JSON.stringify(contextOf(session)),
  );
  return chatContextSchema.nullable().parse(JSON.parse(key));
}

export function sendMessage(
  workspace: Workspace,
  chatId: string | null,
  agent: AgentChoice | null,
  text: string,
  withContext: boolean,
  draftId?: string,
): void {
  const context = withContext ? currentContext(workspace) : null;
  if (chatId !== null) {
    workspace.agents.send(chatId, text, context);
    return;
  }
  if (agent === null) return;
  const created = workspace.agents.start(agent, text, context, draftId);
  workspace.side.update((panel) => ({
    ...showChat(panel, created),
    draftAgent: null,
  }));
}

export function useSendMessage(): (
  chatId: string | null,
  agent: AgentChoice | null,
  text: string,
  withContext: boolean,
  draftId?: string,
) => void {
  const workspace = useWorkspace();
  return (chatId, agent, text, withContext, draftId) => {
    sendMessage(workspace, chatId, agent, text, withContext, draftId);
  };
}
