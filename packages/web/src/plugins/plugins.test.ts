import assert from "node:assert/strict";
import { test } from "node:test";
import { manifestSchema } from "@conotes/protocol";
import type { InstalledPlugin } from "@conotes/protocol";
import type { App, BaseApp, Manifest, Panel } from "../app/api";
import { commands, reservedShiftHotkeys } from "../app/commands";
import { eventBus } from "../app/events";
import { lifetime } from "../app/lifetime";
import type {
  ConnectionStatus,
  SocketClient,
  WorkspaceSummary,
} from "../connection/socketClient";
import { createStore } from "../state/store";
import type { Workspace } from "../workspace/workspace";
import { emptyWorkspace } from "../workspace/workspaceState";
import { createPluginManager } from "./manager";
import { createPluginApp } from "./pluginApp";

const sessionStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};
Object.assign(globalThis, {
  sessionStorage,
  window: {
    sessionStorage,
    location: { search: "", href: "http://localhost/" },
  },
});

function fakeWorkspace(): Workspace {
  const client: SocketClient = {
    clientId: "test-client",
    status: createStore<ConnectionStatus>("open"),
    workspaces: createStore<readonly WorkspaceSummary[] | null>(null),
    send: () => undefined,
    isOpen: () => true,
    onMessage: () => () => undefined,
    onOpen: () => () => undefined,
    leave: (go) => {
      go();
    },
    guardLeaving: () => () => undefined,
    close: () => undefined,
  };
  const { track } = lifetime();
  const bus = eventBus();
  const registry = commands(() => ({ page: null, selection: null }), track);
  const panels = createStore<readonly Panel[]>([]);
  const baseApp: BaseApp = {
    apiVersion: 1,
    workspace: { id: "ws-1", name: "Demo" },
    pages: {
      list: () => [],
      get: () => null,
      active: () => null,
      open: () => undefined,
      create: () => Promise.reject(new Error("unused")),
      read: () => Promise.resolve(""),
      links: () => Promise.resolve([]),
    },
    files: {
      list: () => [],
      url: (path) => `/files/ws-1/${path}`,
      open: () => undefined,
      save: () => Promise.reject(new Error("unused")),
    },
    editor: {
      selection: () => null,
      insert: () => false,
      place: () => null,
      onFiles: () => () => undefined,
      onLink: () => () => undefined,
    },
    agents: {
      list: () => [],
      start: () => "chat-1",
      chats: () => [],
    },
    commands: registry.api,
    ui: {
      addPanel(panel) {
        panels.update((all) => [...all, panel]);
        return () => {
          panels.update((all) => all.filter((entry) => entry.id !== panel.id));
        };
      },
      openPanel: () => undefined,
      notice: () => undefined,
    },
    blocks: {
      add: () => () => undefined,
    },
    on: bus.on,
  };
  const state = createStore({ ...emptyWorkspace, joined: true, name: "Demo" });
  const workspace = {
    id: "ws-1",
    client,
    state,
    runtime: { app: baseApp, panels },
  };
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
  return workspace as unknown as Workspace;
}

function pluginRow(
  id: string,
  version: string,
  enabled: boolean,
  revision: string,
): InstalledPlugin {
  return {
    manifest: { id, name: id, version, apiVersion: 1, main: "main.js" },
    enabled,
    root: `/api/plugins/${id}/${revision}/`,
  };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

test("hotkeys accept Mod+Shift letters/digits outside the reserved list and name the owner on conflict", () => {
  const { track, dispose } = lifetime();
  const registry = commands(() => ({ page: null, selection: null }), track);
  try {
    for (const letter of reservedShiftHotkeys) {
      assert.throws(
        () =>
          registry.api.add({
            id: `bad-${letter}`,
            name: "Bad",
            hotkey: `Mod+Shift+${letter.toUpperCase()}`,
            run: () => undefined,
          }),
        /Unsupported or reserved hotkey/,
      );
    }
    registry.api.add({
      id: "links:insert",
      name: "Insert link",
      hotkey: "Mod+Shift+L",
      run: () => undefined,
    });
    registry.api.add({
      id: "digit",
      name: "Digit",
      hotkey: "Mod+Shift+1",
      run: () => undefined,
    });
    assert.throws(
      () =>
        registry.api.add({
          id: "other:insert",
          name: "Other",
          hotkey: "Mod+Shift+L",
          run: () => undefined,
        }),
      /by links:insert/,
    );
  } finally {
    dispose();
  }
});

test("pluginApp isolates errors, cleans up on dispose, and throws on every call after unload", async () => {
  const workspace = fakeWorkspace();
  const errors: string[] = [];
  const instance = createPluginApp(
    workspace,
    "demo",
    (error) => errors.push(error),
    () => undefined,
  );

  instance.app.commands.add({
    id: "boom",
    name: "Boom",
    when() {
      throw new Error("when-fail");
    },
    run() {
      throw new Error("run-fail");
    },
  });
  assert.equal(workspace.runtime.app.commands.run("demo:boom"), false);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(errors.some((line) => line.includes("Boom when")));

  instance.app.commands.add({
    id: "run-boom",
    name: "RunBoom",
    run() {
      throw new Error("explode");
    },
  });
  assert.equal(workspace.runtime.app.commands.run("demo:run-boom"), true);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(errors.some((line) => line.includes("RunBoom")));

  instance.dispose();
  assert.equal(
    workspace.runtime.app.commands.list().some((c) => c.id.startsWith("demo:")),
    false,
  );
  assert.throws(() => instance.app.workspace, /Plugin unloaded/);
  assert.throws(() => instance.app.pages.list(), /Plugin unloaded/);
  assert.throws(() => instance.app.files.list(), /Plugin unloaded/);
  assert.throws(() => instance.app.editor.insert("x"), /Plugin unloaded/);
  assert.throws(() => instance.app.agents.list(), /Plugin unloaded/);
  assert.throws(() => instance.app.commands.list(), /Plugin unloaded/);
  assert.throws(() => {
    instance.app.ui.notice({ title: "x" });
  }, /Plugin unloaded/);
  assert.throws(() => instance.app.storage.mine.get("x"), /Plugin unloaded/);
  assert.throws(() => instance.app.storage.shared.get("x"), /Plugin unloaded/);
  assert.throws(
    () => instance.app.on("page.edited", () => undefined),
    /Plugin unloaded/,
  );
});

test("turning a plugin off while its import is running never activates it, and updating disposes the old instance", async () => {
  const workspace = fakeWorkspace();
  const rev1 = "a".repeat(64);
  const rev2 = "b".repeat(64);
  let serverList: InstalledPlugin[] = [pluginRow("slow", "1.0.0", true, rev1)];
  let releaseImport: ((value: unknown) => void) | undefined;
  let activations = 0;
  let cleanups = 0;

  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve(jsonResponse(serverList));
  try {
    const manager = createPluginManager(
      workspace,
      createStore(false),
      (url) => {
        if (url.includes(rev1)) {
          return new Promise((resolve) => {
            releaseImport = resolve;
          });
        }
        return Promise.resolve({
          default() {
            activations++;
            return () => {
              cleanups++;
            };
          },
        });
      },
    );

    await manager.refresh();
    assert.ok(releaseImport);

    serverList = [pluginRow("slow", "1.0.0", false, rev1)];
    await manager.refresh({ action: "toggle", id: "slow", enabled: false });

    releaseImport({
      default() {
        activations++;
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(activations, 0);

    serverList = [pluginRow("slow", "2.0.0", true, rev2)];
    await manager.refresh({ action: "install" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(activations, 1);
    assert.equal(cleanups, 0);

    const rev3 = "c".repeat(64);
    serverList = [pluginRow("slow", "3.0.0", true, rev3)];
    await manager.refresh({ action: "install" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(activations, 2);
    assert.equal(cleanups, 1);

    const stop = manager.listen();
    stop();
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("paused manager does not run plugins until resume is called", async () => {
  const workspace = fakeWorkspace();
  const rev = "d".repeat(64);
  const serverList = [pluginRow("demo", "1.0.0", true, rev)];
  let ran = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () => Promise.resolve(jsonResponse(serverList));
  try {
    const manager = createPluginManager(workspace, createStore(true), () =>
      Promise.resolve({
        default() {
          ran++;
        },
      }),
    );
    await manager.refresh();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(manager.paused.get(), true);
    assert.equal(ran, 0);

    manager.resume();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(manager.paused.get(), false);
    assert.equal(ran, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a plugin that fails while starting leaves nothing registered", async () => {
  const workspace = fakeWorkspace();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = () =>
    Promise.resolve(
      jsonResponse([pluginRow("half", "1.0.0", true, "e".repeat(64))]),
    );
  try {
    const manager = createPluginManager(workspace, createStore(false), () =>
      Promise.resolve({
        default(app: App) {
          app.commands.add({ id: "left", name: "Left", run: () => undefined });
          throw new Error("half way");
        },
      }),
    );
    await manager.refresh();
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(manager.rows.get()[0]?.error, "Loading: Error: half way");
    assert.deepEqual(workspace.runtime.app.commands.list(), []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("an approved plugin tells the server whether it started in this tab", async () => {
  const workspace = fakeWorkspace();
  const originalFetch = globalThis.fetch;
  const reports: unknown[] = [];
  let list: InstalledPlugin[] = [];
  globalThis.fetch = (_url, init) => {
    const body: unknown =
      typeof init?.body === "string" ? JSON.parse(init.body) : {};
    if (
      typeof body === "object" &&
      body !== null &&
      "action" in body &&
      body.action === "report"
    ) {
      reports.push(body);
    }
    return Promise.resolve(jsonResponse(list));
  };
  const settled = () => new Promise((resolve) => setTimeout(resolve, 10));
  try {
    const paused = createStore(false);
    const manager = createPluginManager(workspace, paused, (url) =>
      Promise.resolve({
        default() {
          if (url.includes("bad")) throw new Error("boom");
        },
      }),
    );
    const good = "a".repeat(64);
    const bad = `bad${"b".repeat(61)}`;
    const off = "c".repeat(64);
    const report = { action: "report", id: "demo" };
    list = [pluginRow("demo", "1.0.0", true, good)];
    await manager.installProposed("p1", "demo");
    await settled();
    assert.deepEqual(reports.splice(0), [
      { ...report, revision: good, error: null },
    ]);

    list = [pluginRow("demo", "1.1.0", true, bad)];
    await manager.installProposed("p2", "demo");
    await settled();
    assert.deepEqual(reports.splice(0), [
      { ...report, revision: bad, error: "Loading: Error: boom" },
    ]);

    list = [pluginRow("demo", "1.1.1", false, off)];
    await manager.installProposed("p3", "demo");
    paused.update(() => true);
    await manager.installProposed("p3", "demo");
    await settled();
    assert.deepEqual(reports, []);

    list = [pluginRow("demo", "1.2.0", true, off)];
    await manager.installProposed("p3", "demo");
    assert.deepEqual(reports, [
      {
        ...report,
        revision: off,
        error: "Plugins are turned off in this tab, so it did not start.",
      },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("the published Manifest type has the same fields as the checked one", () => {
  const all: Required<Manifest> = {
    id: "demo",
    name: "Demo",
    version: "1.0.0",
    apiVersion: 1,
    author: "Ana",
    description: "A demo",
    main: "main.js",
    styles: "styles.css",
    blocks: [{ language: "demo", description: "Draws", example: "x" }],
    inline: [{ name: "Demo", description: "Draws", example: "x" }],
  };
  assert.deepEqual(manifestSchema.parse(all), all);
  assert.deepEqual(
    Object.keys(manifestSchema.shape).toSorted(),
    Object.keys(all).toSorted(),
  );
});
