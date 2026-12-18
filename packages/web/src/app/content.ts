import { canEditAs, parseMarkdown, schema, writeMarkdown } from "@conotes/core";
import { clientMessageSchema, protocolVersion } from "@conotes/protocol";
import type { ServerMessage, TreeEntry } from "@conotes/protocol";
import { linkedPath, workspaceFileUrl } from "../files/fileUrl";
import { fileHref, saveFile } from "../files/saveFile";
import { viewerKind } from "../files/viewerKind";
import { openPageById, openEntry } from "../workspace/actions";
import { entryById, folderOf, nameOf, parentOf } from "../workspace/pageTree";
import type { Workspace } from "../workspace/workspace";
import { roleAtEntry } from "../workspace/workspaceState";
import type { WorkspaceState } from "../workspace/workspaceState";
import type { App, Dispose, Link, Page } from "./api";

function describe(
  tree: WorkspaceState,
  entry: TreeEntry | undefined,
): Page | null {
  if (entry?.kind !== "page" || entry.id === null) return null;
  return {
    id: entry.id,
    path: entry.path,
    title: entry.title,
    icon: entry.icon ?? null,
    parent: parentOf(tree, entry.path)?.id ?? null,
    canEdit: canEditAs(roleAtEntry(tree, entry)),
  };
}
export function pagesOf(tree: WorkspaceState): Page[] {
  return [...tree.entries.values()].flatMap(
    (entry) => describe(tree, entry) ?? [],
  );
}
export function linksOf(
  tree: WorkspaceState,
  path: string,
  markdown: string,
): Link[] {
  const result: Link[] = [];
  function add(text: unknown, href: unknown) {
    if (typeof href !== "string") return;
    const label = typeof text === "string" ? text : "";
    const local = linkedPath(folderOf(path), href);
    if (local === null) {
      result.push({
        text: label,
        href,
        target: { external: href },
        broken: false,
      });
      return;
    }
    const entry =
      tree.entries.get(local) ??
      tree.entries.get(local.replace(/\.md$/, "")) ??
      tree.entries.get(local + ".md");
    const target = entry?.id
      ? { page: entry.id }
      : { file: entry?.path ?? local };
    result.push({ text: label, href, target, broken: !entry });
  }
  let run: { link: Link; href: unknown; end: number } | null = null;
  parseMarkdown(markdown).doc.descendants((node, pos) => {
    const mark = node.marks.find(({ type }) => type.name === "link");
    if (mark && node.isText) {
      const { href } = mark.attrs;
      if (run?.href === href && run?.end === pos)
        run.link.text += node.textContent;
      else {
        add(node.textContent, href);
        const link = result.at(-1);
        run = link ? { link, href, end: pos } : null;
      }
      if (run) run.end = pos + node.nodeSize;
      return;
    }
    if (node.type.name === "image") add(node.attrs.alt, node.attrs.src);
    if (node.type.name === "artifact" || node.type.name === "page_chip")
      add(node.attrs.title, node.attrs.href);
  });
  return result;
}
export function content(
  w: Workspace,
  track: (stop: Dispose) => Dispose,
): Pick<App, "pages" | "files"> & {
  editor: Omit<App["editor"], "onFiles" | "onLink">;
} {
  const get = (id: string) =>
    describe(w.state.get(), entryById(w.state.get(), id));
  const active = () => get(w.tabs.get().active ?? "");
  const editor = (id: string) =>
    w.pages.sessions.get().get(id)?.state.get().editor;
  function requirePage(id: string) {
    const page = get(id);
    if (!page) throw new Error("Unknown page");
    return page;
  }
  function request<T>(
    pageId: string,
    send: () => void,
    receive: (message: ServerMessage) => T | undefined,
    finish?: Dispose,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      if (!w.client.isOpen()) {
        reject(new Error("Offline"));
        return;
      }
      const timer = setTimeout(() => {
        stop();
      }, 15000);
      const off = w.client.onMessage((message) => {
        if (
          (message.type === "error" || message.type === "page.gone") &&
          message.pageId === pageId
        ) {
          reject(
            new Error(message.type === "error" ? message.message : "Page gone"),
          );
          stop();
          return;
        }
        const value = receive(message);
        if (value !== undefined) {
          resolve(value);
          stop();
        }
      });
      const state = { stopped: false };
      const stop = track(() => {
        state.stopped = true;
        clearTimeout(timer);
        off();
        finish?.();
        reject(new Error("Page request cancelled or timed out"));
      });
      if (!state.stopped) send();
    });
  }
  const pending = new Map<string, Promise<string>>();
  const queue: (() => void)[] = [];
  let running = 0;
  function read(id: string) {
    const existing = pending.get(id);
    if (existing) return existing;
    const result = new Promise<string>((resolve, reject) => {
      function start() {
        running++;
        void fetchPage(id)
          .then(resolve, reject)
          .finally(() => {
            pending.delete(id);
            running--;
            queue.shift()?.();
          });
      }
      if (running < 4) start();
      else queue.push(start);
    });
    pending.set(id, result);
    return result;
  }
  async function fetchPage(id: string) {
    requirePage(id);
    const current = editor(id);
    if (current) return current.markdown();
    const temporary = !w.pages.sessions.get().has(id);
    return request(
      id,
      () => {
        if (temporary) w.client.send({ type: "page.subscribe", pageId: id });
      },
      (m) =>
        m.type === "page.snapshot" && m.pageId === id
          ? writeMarkdown(null, schema.nodeFromJSON(m.doc))
          : undefined,
      () => {
        if (temporary && !w.pages.sessions.get().has(id))
          w.client.send({ type: "page.unsubscribe", pageId: id });
      },
    );
  }
  function file(path: string) {
    const entry = w.state.get().entries.get(path);
    if (!entry || entry.kind === "page") throw new Error("Unknown file");
    return entry;
  }
  return {
    pages: {
      get,
      active,
      list: () => pagesOf(w.state.get()),
      open(id) {
        openPageById(w, requirePage(id).id);
      },
      async create({ title = "Untitled", parent = null } = {}) {
        const pageId = crypto.randomUUID();
        const path = parent === null ? null : requirePage(parent).path;
        const message = {
          type: "page.create",
          pageId,
          title,
          parent: path,
        } as const;
        clientMessageSchema.parse({ ...message, v: protocolVersion });
        return request(
          pageId,
          () => {
            w.client.send(message);
          },
          () => get(pageId) ?? undefined,
        );
      },
      read,
      async links(id) {
        const markdown = await read(id);
        return linksOf(w.state.get(), requirePage(id).path, markdown);
      },
    },
    files: {
      list: () =>
        [...w.state.get().entries.values()]
          .filter((e) => e.kind !== "page")
          .map(({ path }) => {
            const kind = viewerKind(path);
            return {
              path,
              name: nameOf(path),
              kind:
                kind === "image" ? "image" : kind === "frame" ? "app" : "other",
            };
          }),
      url: (path) =>
        workspaceFileUrl(w.place.filesRoot, path, file(path).version),
      open: (path) => {
        openEntry(w, file(path));
      },
      async save(data, { name, page } = {}) {
        const { path: from } = requirePage(page ?? w.tabs.get().active ?? "");
        const given = name ?? (data instanceof File ? data.name : "");
        const path = await saveFile(w.place.filesRoot, from, given, data);
        return { path, href: fileHref(from, path) };
      },
    },
    editor: {
      selection() {
        const pageId = w.tabs.get().active;
        const current = editor(pageId ?? "");
        return pageId && current
          ? { pageId, text: current.selectedText() }
          : null;
      },
      insert(markdown) {
        const page = active();
        return !!page?.canEdit && !!editor(page.id)?.insertMarkdown(markdown);
      },
      place: (label) => editor(active()?.id ?? "")?.holdPlace(label) ?? null,
    },
  };
}
