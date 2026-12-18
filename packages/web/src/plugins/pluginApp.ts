import type { App, Dispose, Panel } from "../app/api";
import { lifetime } from "../app/lifetime";
import type { Workspace } from "../workspace/workspace";
import { createPluginStorage } from "./storage";

export interface PluginInstance {
  app: App;
  dispose: Dispose;
  track: (off: Dispose) => Dispose;
  fail: (name: string, error: unknown) => void;
}

export function createPluginApp(
  workspace: Workspace,
  id: string,
  report: (error: string) => void,
  onSettings: (panel: Panel) => void,
): PluginInstance {
  const base = workspace.runtime.app;
  const { track, dispose } = lifetime();
  let active = true;

  function fail(name: string, error: unknown): void {
    if (!active) return;
    queueMicrotask(() => {
      if (active) report(`${name}: ${String(error)}`);
    });
  }

  function guard<T extends object>(value: T): T {
    return new Proxy(value, {
      get(target, key) {
        const item: unknown = Reflect.get(target, key);
        if (typeof item !== "function") return item;
        return (...args: unknown[]): unknown => {
          if (!active) throw new Error("Plugin unloaded");
          return Reflect.apply(item, target, args);
        };
      },
    });
  }

  function call(name: string, run: () => unknown): void {
    try {
      void Promise.resolve(run()).catch((error: unknown) => {
        fail(name, error);
      });
    } catch (error) {
      fail(name, error);
    }
  }

  function answering<T>(
    name: string,
    run: (value: T) => boolean,
  ): (value: T) => boolean {
    return (value) => {
      try {
        return run(value);
      } catch (error) {
        fail(name, error);
        return false;
      }
    };
  }

  function panelOf(panel: Panel): Panel {
    return {
      ...panel,
      id: `${id}:${panel.id}`,
      mount(host) {
        if (!active) return () => undefined;
        host.dataset.plugin = id;
        const element = host.ownerDocument.createElement("div");
        host.replaceChildren(element);
        try {
          const stop = panel.mount(element);
          if (typeof stop === "function") {
            return track(() => {
              call(`${panel.name} cleanup`, stop);
            });
          }
          void Promise.resolve(stop).catch((error: unknown) => {
            fail(panel.name, error);
            element.textContent = String(error);
          });
        } catch (error) {
          fail(panel.name, error);
          element.textContent = String(error);
        }
        return () => undefined;
      },
    };
  }

  const app: App = guard<App>({
    apiVersion: 1,
    get workspace() {
      if (!active) throw new Error("Plugin unloaded");
      return base.workspace;
    },
    pages: guard({ ...base.pages }),
    files: guard({ ...base.files }),
    agents: guard({ ...base.agents }),
    editor: guard({
      ...base.editor,
      onFiles: (take) => track(base.editor.onFiles(answering("Files", take))),
      onLink: (open) => track(base.editor.onLink(answering("Links", open))),
    }),
    storage: {
      mine: guard(createPluginStorage(workspace, id, "mine", track, call)),
      shared: guard(createPluginStorage(workspace, id, "shared", track, call)),
    },
    on(event, listener) {
      return track(
        base.on(event, (value) => {
          call(event, (): unknown => listener(value));
        }),
      );
    },
    commands: guard<App["commands"]>({
      list: () => base.commands.list(),
      run(key) {
        return base.commands.run(`${id}:${key}`) || base.commands.run(key);
      },
      add(command) {
        return track(
          base.commands.add({
            ...command,
            id: `${id}:${command.id}`,
            when(context) {
              try {
                return command.when?.(context) ?? true;
              } catch (error) {
                fail(`${command.name} when`, error);
                return false;
              }
            },
            run(context) {
              call(command.name, () => command.run(context));
            },
          }),
        );
      },
    }),
    ui: guard<App["ui"]>({
      notice(options) {
        base.ui.notice(options);
      },
      addPanel(panel) {
        return track(base.ui.addPanel(panelOf(panel)));
      },
      openPanel(key) {
        const own = `${id}:${key}`;
        base.ui.openPanel(
          workspace.runtime.panels.get().some((panel) => panel.id === own)
            ? own
            : key,
        );
      },
      setSettings(mount) {
        onSettings(
          panelOf({ id: "settings", name: "Settings", icon: "", mount }),
        );
      },
    }),
    inline: guard<App["inline"]>({
      add(matcher) {
        return track(
          workspace.runtime.renderers.inline.add(
            {
              name: matcher.name,
              pattern: matcher.pattern,
              draw(match, replace, doc) {
                const element = doc.createElement("span");
                element.dataset.plugin = id;
                element.append(matcher.draw(match, replace, doc));
                return element;
              },
            },
            (error) => {
              fail(matcher.name, error);
              base.ui.notice({
                title: `${matcher.name} was turned off`,
                detail: String(error),
              });
            },
          ),
        );
      },
    }),
    blocks: guard<App["blocks"]>({
      add(renderer) {
        return track(
          base.blocks.add({
            languages: renderer.languages,
            create(doc) {
              try {
                const drawing = renderer.create(doc);
                const element = doc.createElement("div");
                element.dataset.plugin = id;
                element.append(drawing.element);
                return {
                  element,
                  async show(source, animate, replace) {
                    try {
                      return await drawing.show(source, animate, replace);
                    } catch (error) {
                      fail("Block", error);
                      return String(error);
                    }
                  },
                  destroy() {
                    call("Block cleanup", () => {
                      drawing.destroy();
                    });
                  },
                };
              } catch (error) {
                fail("Block", error);
                return {
                  element: doc.createElement("div"),
                  show: () => String(error),
                  destroy: () => undefined,
                };
              }
            },
          }),
        );
      },
    }),
  });

  return {
    app,
    track,
    fail,
    dispose() {
      dispose();
      active = false;
    },
  };
}
