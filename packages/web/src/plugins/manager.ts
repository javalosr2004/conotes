import { pluginListSchema } from "@conotes/protocol";
import type { InstalledPlugin } from "@conotes/protocol";
import { askServer } from "../accounts/accountApi";
import type { Dispose, Panel } from "../app/api";
import { createStore } from "../state/store";
import type { Store } from "../state/store";
import type { Workspace } from "../workspace/workspace";
import { createPluginApp } from "./pluginApp";
import type { PluginInstance } from "./pluginApp";

const startMarker = "conotes.plugins.starting";

export interface PluginRow extends InstalledPlugin {
  error?: string;
  settings?: Panel | undefined;
}

export interface PluginManager {
  rows: Store<PluginRow[]>;
  paused: Store<boolean>;
  listen(): Dispose;
  refresh(body?: unknown): Promise<void>;
  resume(): void;
}

function setStartMarker(active: boolean): void {
  try {
    if (active) sessionStorage.setItem(startMarker, "1");
    else sessionStorage.removeItem(startMarker);
  } catch {
    return;
  }
}

function askedOff(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("plugins") === "off";
}

function takeUnfinishedStart(): boolean {
  try {
    const unfinished = sessionStorage.getItem(startMarker) !== null;
    sessionStorage.removeItem(startMarker);
    return unfinished;
  } catch {
    return false;
  }
}

function clearPluginsQueryParam(): void {
  if (typeof window === "undefined") return;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get("plugins") !== "off") return;
    url.searchParams.delete("plugins");
    const search = url.searchParams.toString();
    const next = `${url.pathname}${search === "" ? "" : `?${search}`}${url.hash}`;
    window.history.replaceState(null, "", next);
  } catch {
    return;
  }
}

export const lastStartUnfinished = takeUnfinishedStart();
const pausedThisVisit = createStore(askedOff() || lastStartUnfinished);

export async function requestPlugins(
  body?: unknown,
): Promise<InstalledPlugin[]> {
  const result = await askServer("/api/plugins", body, pluginListSchema);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

export function createPluginManager(
  workspace: Workspace,
  paused: Store<boolean> = pausedThisVisit,
  loadModule: (url: string) => Promise<unknown> = (url) => import(url),
): PluginManager {
  const rows = createStore<PluginRow[]>([]);
  const running = new Map<string, PluginInstance>();
  let closed = false;
  let generation = 0;
  let loading = 0;

  async function startPlugin(row: PluginRow): Promise<void> {
    const { root, manifest } = row;
    const { id } = manifest;
    const update = (change: Partial<PluginRow>): void => {
      if (running.get(id) !== instance) return;
      rows.update((all) =>
        all.map((entry) =>
          entry.root === root ? { ...entry, ...change } : entry,
        ),
      );
    };
    const instance = createPluginApp(
      workspace,
      id,
      (error) => {
        update({ error });
      },
      (settings) => {
        update({ settings });
      },
    );
    running.set(id, instance);
    setStartMarker(true);
    loading++;
    try {
      const url = root + (manifest.main ?? "main.js");
      const loaded: unknown = await loadModule(url);
      if (closed || running.get(id) !== instance) return;
      if (
        loaded === null ||
        typeof loaded !== "object" ||
        !("default" in loaded) ||
        typeof loaded.default !== "function"
      ) {
        throw new Error("Expected a default function");
      }
      if (manifest.styles !== undefined) {
        const style = document.createElement("link");
        style.rel = "stylesheet";
        const scoped = "CSSScopeRule" in window ? "?scoped" : "";
        style.href = root + manifest.styles + scoped;
        style.onerror = () => {
          instance.fail("Styles", `Could not load ${manifest.styles ?? ""}`);
        };
        document.head.append(style);
        instance.track(() => {
          style.remove();
        });
      }
      const stop: unknown = await Reflect.apply(loaded.default, undefined, [
        instance.app,
      ]);
      if (typeof stop === "function") {
        instance.track(() => {
          try {
            void Promise.resolve(Reflect.apply(stop, undefined, [])).catch(
              (error: unknown) => {
                instance.fail("Cleanup", error);
              },
            );
          } catch (error) {
            instance.fail("Cleanup", error);
          }
        });
      }
    } catch (error) {
      update({ error: `Loading: ${String(error)}`, settings: undefined });
      instance.dispose();
    } finally {
      loading--;
      if (!closed && loading === 0) setStartMarker(false);
    }
  }

  async function refresh(body?: unknown): Promise<void> {
    const turn = ++generation;
    const list = await requestPlugins(body);
    if (closed || turn !== generation) return;
    const previous = rows.get();
    const next = list.map(
      (plugin) =>
        previous.find(
          (entry) =>
            entry.root === plugin.root && entry.enabled === plugin.enabled,
        ) ?? plugin,
    );
    for (const [id, instance] of running) {
      if (
        !next.some(
          (entry) => entry.manifest.id === id && previous.includes(entry),
        )
      ) {
        running.delete(id);
        instance.dispose();
      }
    }
    rows.update(() => next);
    if (!paused.get()) {
      for (const row of next) {
        if (row.enabled && !running.has(row.manifest.id)) {
          void startPlugin(row);
        }
      }
    }
  }

  function resume(): void {
    clearPluginsQueryParam();
    paused.update(() => false);
    for (const row of rows.get()) {
      if (row.enabled && !running.has(row.manifest.id)) {
        void startPlugin(row);
      }
    }
  }

  function listen(): Dispose {
    closed = false;
    const reload = (): void => {
      void refresh().catch((error: unknown) => {
        if (!closed) {
          workspace.runtime.app.ui.notice({
            title: "Plugins",
            detail: String(error),
          });
        }
      });
    };
    const off = workspace.client.onMessage((message) => {
      if (
        message.type === "workspace.joined" ||
        (message.type === "plugins.changed" && message.scope === "list")
      ) {
        reload();
      }
    });
    if (workspace.state.get().joined) reload();
    return () => {
      closed = true;
      off();
      for (const instance of running.values()) instance.dispose();
      running.clear();
      setStartMarker(false);
    };
  }

  return { rows, paused, listen, refresh, resume };
}
