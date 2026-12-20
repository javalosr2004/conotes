import type { ComponentType } from "react";
import { ChatPanel } from "../chat/ChatPanel";
import { JobList } from "../jobs/JobList";
import { lifetime } from "./lifetime";
import type { Renderers } from "@conotes/editor";
import type { Store } from "../state/store";
import { createRenderers } from "@conotes/editor";
import { toggled } from "../side/panelState";
import { createStore } from "../state/store";
import { slashList } from "../toolbar/commands";
import { openDialog } from "../workspace/actions";
import type { Workspace } from "../workspace/workspace";
import { withNotice } from "../workspace/workspaceUi";
import { createPluginManager } from "../plugins/manager";
import type { PluginManager } from "../plugins/manager";
import { agentApi } from "./agents";
import type { BaseApp as App, IncomingFiles, OpenedLink, Panel } from "./api";
import { commands } from "./commands";
import { content } from "./content";
import { eventBus, watchEvents } from "./events";
import { addFileInserting } from "./fileInserting";
import { handlers } from "./handlers";
import type { Handlers } from "./handlers";

type Tab = Panel | (Omit<Panel, "mount"> & { Component: ComponentType });
interface Runtime {
  app: App;
  events: ReturnType<typeof watchEvents>;
  files: Handlers<IncomingFiles>;
  links: Handlers<OpenedLink>;
  renderers: Renderers;
  panels: Store<readonly Tab[]>;
  items: ReturnType<typeof commands>["items"];
  keydown: (event: KeyboardEvent) => void;
  plugins: PluginManager;
}
export function createRuntime(w: Workspace): Runtime {
  const { track } = lifetime();
  const guest = w.account?.session.kind === "guest";
  const bus = eventBus();
  const data = content(w, track);
  const registry = commands(
    () => ({ page: data.pages.active(), selection: data.editor.selection() }),
    track,
  );
  const files = handlers<IncomingFiles>();
  const links = handlers<OpenedLink>();
  const panels = createStore<readonly Tab[]>([]);
  function register(tab: Tab) {
    if (panels.get().some((p) => p.id === tab.id))
      throw new Error("Panel already registered: " + tab.id);
    panels.update((all) => [...all, tab]);
    return track(() => {
      panels.update((all) => all.filter((p) => p !== tab));
      if (w.side.get().tab === tab.id)
        w.side.update((side) => ({ ...side, tab: "chats" }));
    });
  }
  const renderers = createRenderers();
  const app: App = {
    apiVersion: 1,
    get workspace() {
      return { id: w.id, name: w.state.get().name };
    },
    ...data,
    editor: {
      ...data.editor,
      onFiles: (take) => track(files.add(take)),
      onLink: (open) => track(links.add(open)),
    },
    agents: agentApi(w),
    commands: registry.api,
    ui: {
      addPanel: (panel) => register({ ...panel }),
      openPanel(id) {
        if (!guest && panels.get().some((tab) => tab.id === id))
          w.side.update((side) => ({
            ...side,
            open: true,
            tab: id,
            jobForm: null,
          }));
      },
      notice({ title, detail = "" }) {
        w.ui.update((ui) => withNotice(ui, { title, detail }));
      },
    },
    blocks: { add: (renderer) => track(renderers.add(renderer)) },
    on: (event, listener) => track(bus.on(event, listener)),
  };
  for (const part of Object.values(app))
    if (typeof part === "object") Object.freeze(part);
  Object.freeze(app);
  register({ id: "chats", name: "Chats", icon: "chat", Component: ChatPanel });
  register({ id: "jobs", name: "Jobs", icon: "clock", Component: JobList });
  app.commands.add({
    id: "find",
    name: "Quick find",
    hotkey: "Mod+K",
    run: () => {
      openDialog(w, { kind: "find" });
    },
  });
  if (!guest)
    app.commands.add({
      id: "panel",
      name: "Toggle side panel",
      hotkey: "Mod+J",
      run: () => {
        w.side.update(toggled);
      },
    });
  for (const { id, label, icon, keywords } of slashList) {
    app.commands.add({
      id,
      name: label,
      icon,
      keywords,
      slash: true,
      when: ({ page }) => !!page?.canEdit,
      run: ({ page }) => {
        if (page)
          w.pages.sessions.get().get(page.id)?.state.get().editor?.run(id);
      },
    });
  }
  addFileInserting(app);
  const events = watchEvents(w, app, bus.emit, track);
  return {
    app,
    events,
    files,
    links,
    renderers,
    panels,
    items: registry.items,
    keydown: registry.keydown,
    plugins: createPluginManager(w),
  };
}
