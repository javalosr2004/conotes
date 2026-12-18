export type Dispose = () => void;
export interface Page {
  id: string;
  path: string;
  title: string;
  icon: string | null;
  parent: string | null;
  canEdit: boolean;
}
export interface Link {
  text: string;
  href: string;
  target: { page: string } | { file: string } | { external: string };
  broken: boolean;
}
export interface Selection {
  pageId: string;
  text: string;
}
export interface Chat {
  id: string;
  title: string;
  status: string;
  agent: string;
}
export interface Events {
  "page.created": Page;
  "page.removed": Page;
  "page.renamed": Page;
  "page.moved": Page;
  "files.changed": null;
  "page.opened": string;
  "page.closed": string;
  "page.active": string | null;
  "page.edited": string;
  "selection.changed": Selection | null;
  "chat.status": Chat;
  "job.changed": string;
  "inbox.changed": null;
  "comment.added": { pageId: string; threadId: string; commentId: string };
}
export interface IncomingFiles {
  page: Page;
  files: readonly File[];
}
export interface OpenedLink {
  page: Page;
  href: string;
}
export interface SavedFile {
  path: string;
  href: string;
}
export interface Place {
  insert(markdown: string): boolean;
  release(): void;
}
export interface Context {
  page: Page | null;
  selection: Selection | null;
}
export interface CommandInfo {
  id: string;
  name: string;
  icon?: string;
  keywords?: string;
  hotkey?: string;
  slash?: boolean;
}
export interface Command extends CommandInfo {
  when?(context: Context): boolean;
  run(context: Context): void | Promise<void>;
}
export interface Panel {
  id: string;
  name: string;
  icon: string;
  mount: ((element: HTMLElement) => void) | ((element: HTMLElement) => Dispose);
}
export type Replace = (text: string) => boolean;
export interface Renderer {
  languages: readonly string[];
  create(document: Document): {
    readonly element: HTMLElement;
    show(
      source: string,
      animate: boolean,
      replace: Replace | null,
    ): string | null | Promise<string | null>;
    destroy(): void;
  };
}
export interface InlineMatcher {
  name: string;
  pattern: RegExp;
  draw(
    match: readonly string[],
    replace: Replace | null,
    document: Document,
  ): HTMLElement;
}
export interface PluginStorage {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  entries(): Promise<[string, unknown][]>;
  onChange(listener: (key: string, value: unknown) => unknown): Dispose;
}
export interface App extends BaseApp {
  storage: { mine: PluginStorage; shared: PluginStorage };
  inline: { add(matcher: InlineMatcher): Dispose };
  ui: BaseApp["ui"] & { setSettings(mount: Panel["mount"]): void };
}
export interface BaseApp {
  readonly apiVersion: 1;
  readonly workspace: { id: string; name: string };
  pages: {
    list(): Page[];
    get(id: string): Page | null;
    active(): Page | null;
    open(id: string): void;
    create(options?: { title?: string; parent?: string | null }): Promise<Page>;
    read(id: string): Promise<string>;
    links(id: string): Promise<Link[]>;
  };
  files: {
    list(): { path: string; name: string; kind: "image" | "app" | "other" }[];
    url(path: string): string;
    open(path: string): void;
    save(
      data: Blob,
      options?: { name?: string; page?: string },
    ): Promise<SavedFile>;
  };
  editor: {
    selection(): Selection | null;
    insert(markdown: string): boolean;
    place(label: string): Place | null;
    onFiles(take: (incoming: IncomingFiles) => boolean): Dispose;
    onLink(open: (link: OpenedLink) => boolean): Dispose;
  };
  agents: {
    list(): {
      id: string;
      name: string;
      computer: string;
      models: { id: string; name: string }[];
    }[];
    start(options: {
      agent?: string;
      text: string;
      page?: string | null;
    }): string;
    chats(): Chat[];
  };
  commands: {
    add(command: Command): Dispose;
    list(): CommandInfo[];
    run(id: string): boolean;
  };
  ui: {
    addPanel(panel: Panel): Dispose;
    openPanel(id: string): void;
    notice(options: { title: string; detail?: string }): void;
  };
  blocks: { add(renderer: Renderer): Dispose };
  on<K extends keyof Events>(
    event: K,
    listener: (value: Events[K]) => unknown,
  ): Dispose;
}
export interface Manifest {
  id: string;
  name: string;
  version: string;
  apiVersion: 1;
  author?: string;
  description?: string;
  main?: string;
  styles?: string;
  blocks?: { language: string; description: string; example?: string }[];
  inline?: { name: string; description: string; example?: string }[];
}
export type PluginActivate = (
  app: App,
) => undefined | Dispose | Promise<undefined | Dispose>;
