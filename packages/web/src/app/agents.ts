import { agentOptions, defaultChoice } from "../agents/agentChoice";
import { showChat } from "../side/panelState";
import type { Workspace } from "../workspace/workspace";
import { signedInUser } from "../workspace/workspaceUser";
import type { App } from "./api";

export function agentApi(w: Workspace): App["agents"] {
  const me = signedInUser(w);
  const ready = () =>
    agentOptions(w.agents.state.get().runtimes, me).filter(
      (option) => option.runtime.online,
    );
  const idOf = (runtime: string, agent: string) => runtime + "/" + agent;
  return {
    list: () =>
      ready().map(({ runtime, agent }) => ({
        id: idOf(runtime.id, agent.id),
        name: agent.name,
        computer: runtime.name,
        models: agent.models.map(({ id, name }) => ({ id, name })),
      })),
    chats: () =>
      [...w.agents.state.get().chats.values()]
        .filter((chat) => me === null || chat.owner === me)
        .map(({ id, title, status, agent }) => ({
          id,
          title,
          status,
          agent: idOf(agent.runtimeId, agent.agent),
        })),
    start({ agent, text, page = w.tabs.get().active }) {
      const options = ready();
      const recent = defaultChoice(w.agents.state.get());
      const chosen =
        options.find(
          (item) =>
            idOf(item.runtime.id, item.agent.id) ===
            (agent ?? (recent && idOf(recent.runtimeId, recent.agent))),
        ) ?? (agent === undefined ? options[0] : undefined);
      if (!chosen || w.account?.session.kind === "guest")
        throw new Error("No ready agent");
      const selection =
        page === null
          ? null
          : (w.pages.sessions
              .get()
              .get(page)
              ?.state.get()
              .editor?.selectionAnchor() ?? null);
      const id = w.agents.start(
        { runtimeId: chosen.runtime.id, agent: chosen.agent.id },
        text,
        page === null ? null : { pageId: page, selection },
      );
      w.side.update((panel) => ({ ...showChat(panel, id), draftAgent: null }));
      return id;
    },
  };
}
