import type { ServerMessage } from "@conotes/protocol";
import type { Workspace } from "../workspace/workspace";
import type { WorkspaceState } from "../workspace/workspaceState";
import type { BaseApp as App, Dispose, Events } from "./api";
import { pagesOf } from "./content";

type Emit = <K extends keyof Events>(event: K, value: Events[K]) => void;
export function eventBus(): { on: App["on"]; emit: Emit } {
  const listeners: { [K in keyof Events]: Set<(value: Events[K]) => unknown> } =
    {
      "page.created": new Set(),
      "page.removed": new Set(),
      "page.renamed": new Set(),
      "page.moved": new Set(),
      "files.changed": new Set(),
      "page.opened": new Set(),
      "page.closed": new Set(),
      "page.active": new Set(),
      "page.edited": new Set(),
      "selection.changed": new Set(),
      "chat.status": new Set(),
      "job.changed": new Set(),
      "inbox.changed": new Set(),
      "comment.added": new Set(),
    };
  function on<K extends keyof Events>(
    event: K,
    listener: (value: Events[K]) => void,
  ) {
    const group = listeners[event];
    group.add(listener);
    return () => {
      group.delete(listener);
    };
  }
  function emit<K extends keyof Events>(event: K, value: Events[K]) {
    for (const listener of [...listeners[event]]) {
      try {
        void Promise.resolve(listener(structuredClone(value))).catch(
          console.error,
        );
      } catch (error) {
        console.error(error);
      }
    }
  }
  return { on, emit };
}

function filesOf(tree: WorkspaceState): string {
  return [...tree.entries.values()]
    .filter((entry) => entry.kind !== "page")
    .map(({ path, version = "" }) => `${path}\n${version}`)
    .sort()
    .join("\n");
}

export function treeEvents(
  emit: Emit,
): (
  message: ServerMessage,
  before: WorkspaceState,
  after: WorkspaceState,
) => void {
  return (
    message: ServerMessage,
    before: WorkspaceState,
    after: WorkspaceState,
  ) => {
    if (message.type !== "tree.changed" && message.type !== "workspace.joined")
      return;
    if (!before.joined) return;
    const old = new Map(pagesOf(before).map((page) => [page.id, page]));
    for (const page of pagesOf(after)) {
      const previous = old.get(page.id);
      old.delete(page.id);
      if (!previous) {
        emit("page.created", page);
        continue;
      }
      if (page.title !== previous.title) emit("page.renamed", page);
      if (page.parent !== previous.parent) emit("page.moved", page);
    }
    for (const page of old.values()) emit("page.removed", page);
    if (filesOf(before) !== filesOf(after)) emit("files.changed", null);
  };
}

export function watchEvents(
  w: Workspace,
  app: App,
  emit: ReturnType<typeof eventBus>["emit"],
  track: (stop: Dispose) => Dispose,
): {
  edit(id: string): void;
  selection(id: string): void;
  receive(message: ServerMessage, before: WorkspaceState): void;
} {
  const tree = treeEvents(emit);
  let tabs = w.tabs.get();
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  track(() => {
    for (const timer of pending.values()) clearTimeout(timer);
    pending.clear();
  });
  track(
    w.tabs.subscribe(() => {
      const old = tabs;
      tabs = w.tabs.get();
      for (const id of old.open)
        if (!tabs.open.includes(id)) {
          clearTimeout(pending.get(id));
          pending.delete(id);
          emit("page.closed", id);
        }
      for (const id of tabs.open)
        if (!old.open.includes(id)) emit("page.opened", id);
      if (tabs.active !== old.active) {
        emit("page.active", tabs.active);
        emit("selection.changed", app.editor.selection());
      }
    }),
  );
  let chats = w.agents.state.get().chats;
  track(
    w.agents.state.subscribe(() => {
      const old = chats;
      chats = w.agents.state.get().chats;
      if (old !== chats)
        for (const chat of app.agents.chats())
          if (old.get(chat.id)?.status !== chat.status)
            emit("chat.status", chat);
    }),
  );
  return {
    edit(id: string) {
      if (!w.tabs.get().open.includes(id)) return;
      clearTimeout(pending.get(id));
      pending.set(
        id,
        setTimeout(() => {
          pending.delete(id);
          emit("page.edited", id);
        }, 250),
      );
    },
    selection(id: string) {
      if (w.tabs.get().active === id)
        emit("selection.changed", app.editor.selection());
    },
    receive(message: ServerMessage, before: WorkspaceState) {
      tree(message, before, w.state.get());
      if (message.type === "inbox.changed") emit("inbox.changed", null);
      if (message.type === "job.changed") emit("job.changed", message.job.id);
      if (message.type === "job.removed") emit("job.changed", message.jobId);
      if (
        message.type === "thread.changed" &&
        w.tabs.get().open.includes(message.pageId)
      ) {
        const { pageId, thread } = message;
        const threads = w.pages.sessions.get().get(pageId)?.state.get()
          .comments.threads;
        if (!threads) return;
        const previous = threads.find((item) => item.id === thread.id);
        for (const comment of thread.comments)
          if (!previous?.comments.some((item) => item.id === comment.id))
            emit("comment.added", {
              pageId,
              threadId: thread.id,
              commentId: comment.id,
            });
      }
    },
  };
}
