import { readdir, realpath, rm } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { canEditAs } from "@conotes/core";
import { readCheckedEntry, removeCheckedFile } from "@conotes/disk";
import { pluginRequestSchema } from "@conotes/protocol";
import { missingAsNull } from "../disk/files";
import type { Plugins } from "../plugins/plugins";
import {
  inTurn,
  listPlugins,
  loadPlugin,
  pluginFile,
  savePlugin,
} from "../plugins/savedPlugins";
import type { PluginPlace, SavedPlugin } from "../plugins/savedPlugins";
import type { Connection } from "../socket/acceptSockets";
import type { Store } from "../store/store";
import { RequestError } from "../workspace/requestError";
import { applyStorage, fileStorage } from "../workspace/storage";
import type { WorkspaceHost } from "../workspace/workspaceHost";
import { ApiRefusal, readJson, sameOrigin, sendJson } from "./apiMessages";

type PluginRequest = ReturnType<typeof pluginRequestSchema.parse>;
type StorageAction = Extract<PluginRequest, { action: "storage" }>;
type ToggleAction = Extract<PluginRequest, { action: "toggle" }>;
type RemoveAction = Extract<PluginRequest, { action: "remove" }>;

interface PluginContext extends PluginPlace {
  plugins: Plugins;
  user: string;
  connections: ReadonlySet<Connection>;
  open: (id: string) => Promise<WorkspaceHost | null>;
  store: Store | undefined;
}

const maxPluginBodyBytes = 8 * 1024 * 1024;

function missing(): never {
  throw new ApiRefusal("not-found", "No such plugin");
}

async function requirePlugin(folder: string, id: string): Promise<SavedPlugin> {
  const saved = await loadPlugin(folder, id);
  if (saved === null) return missing();
  return saved;
}

function notifyPlugins(
  context: PluginContext,
  scope: "list" | "mine" | "shared",
  workspace?: string,
): void {
  for (const connection of context.connections) {
    if (workspace !== undefined && connection.workspaceId() !== workspace) {
      continue;
    }
    const allowed =
      scope === "shared"
        ? context.store?.workspaces.role(
            workspace ?? "",
            connection.person.userId,
          ) !== null
        : connection.person.userId === context.user;
    if (!allowed) continue;
    connection.send({ v: 1, type: "plugins.changed", scope });
  }
}

function contentTypeFor(name: string): string {
  if (name.endsWith(".css")) return "text/css; charset=utf-8";
  if (/\.m?js$/.test(name)) return "text/javascript; charset=utf-8";
  return "application/octet-stream";
}

async function servePluginFile(
  context: PluginContext,
  request: IncomingMessage,
  response: ServerResponse,
  path: string,
): Promise<void> {
  if (request.method !== "GET") return missing();
  const [, , , id = "", revision, ...segments] = path.split("/");
  const saved = await requirePlugin(context.folder, id);
  if (!saved.enabled || revision !== saved.revision) return missing();
  let name: string;
  try {
    name = segments.map((segment) => decodeURIComponent(segment)).join("/");
  } catch {
    return missing();
  }
  const file = saved.bundle.files.find((entry) => entry.path === name);
  if (file === undefined) return missing();
  const data = Buffer.from(file.data, "base64");
  const { searchParams } = new URL(request.url ?? "/", "http://localhost");
  const scoped = searchParams.has("scoped") && name.endsWith(".css");
  response
    .writeHead(200, {
      "Content-Type": contentTypeFor(name),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    })
    .end(
      scoped
        ? `@scope ([data-plugin="${id}"]) {\n${new TextDecoder().decode(data)}\n}`
        : data,
    );
}

async function togglePlugin(
  context: PluginContext,
  action: ToggleAction,
): Promise<void> {
  const saved = await requirePlugin(context.folder, action.id);
  await savePlugin(context, action.id, { ...saved, enabled: action.enabled });
}

async function removePlugin(
  context: PluginContext,
  action: RemoveAction,
): Promise<void> {
  const file = pluginFile(context.folder, action.id);
  await removeCheckedFile(file);
  await rm(join(context.folder, action.id), { recursive: true, force: true });
  context.plugins.removed(context.user, action.id);
  if (action.erase) {
    if (context.store !== undefined) {
      context.store.preferences.erasePlugin(context.user, action.id);
    } else {
      await rm(join(context.base, "plugin-data", action.id), {
        recursive: true,
        force: true,
      });
    }
  }
}

async function changePlugins(
  context: PluginContext,
  action: Exclude<PluginRequest, { action: "storage" | "review" | "report" }>,
): Promise<void> {
  const { plugins, user } = context;
  if (action.action === "install") {
    await plugins.install(user, action.bundle);
  } else if (action.action === "answer") {
    await plugins.answer(user, action.proposal, action.install);
  } else {
    await inTurn(pluginFile(context.folder, action.id), async () => {
      if (action.action === "toggle") await togglePlugin(context, action);
      else await removePlugin(context, action);
    });
  }
  notifyPlugins(context, "list");
}

async function answerPluginStorage(
  context: PluginContext,
  action: StorageAction,
  response: ServerResponse,
): Promise<void> {
  const { workspace, scope, operation, id } = action;
  const write = operation.op !== "read";
  const check = (): void => {
    const role =
      context.store !== undefined
        ? context.store.workspaces.role(workspace, context.user)
        : "owner";
    if (role === null || (write && scope === "shared" && !canEditAs(role))) {
      throw new ApiRefusal(
        "forbidden",
        "You do not have permission for that plugin data",
      );
    }
  };
  check();
  const installed = await readCheckedEntry(pluginFile(context.folder, id), 0);
  if (installed?.kind !== "file") return missing();
  const host = await context.open(workspace);
  if (host === null) return missing();
  const root = scope === "shared" ? await realpath(host.folder) : context.base;
  const absolute =
    scope === "shared"
      ? join(root, ".conotes", "plugins", id, "data.json")
      : join(context.base, "plugin-data", id, `${workspace}.json`);
  try {
    check();
    const { json } =
      context.store !== undefined && scope === "mine"
        ? context.store.preferences.plugin(
            context.user,
            workspace,
            id,
            (source) => applyStorage(source, operation),
          )
        : await fileStorage({ kind: "file", root, absolute }, operation, check);
    if (write) notifyPlugins(context, scope, workspace);
    check();
    sendJson(response, { json });
  } catch (error) {
    if (error instanceof RequestError) {
      throw new ApiRefusal("bad-request", error.message);
    }
    throw error;
  }
}

export async function pruneRemovedUserPlugins(
  dataFolder: string,
  store: Store,
): Promise<void> {
  const root = join(dataFolder, "plugins");
  const entries = (await missingAsNull(readdir(root))) ?? [];
  for (const userId of entries) {
    if (store.accounts.user(userId) === null) {
      await rm(join(root, userId), { recursive: true, force: true });
    }
  }
}

export async function answerPlugins(
  plugins: Plugins,
  request: IncomingMessage,
  response: ServerResponse,
  path: string,
  user: string,
  connections: ReadonlySet<Connection>,
  open: (id: string) => Promise<WorkspaceHost | null>,
  store?: Store,
): Promise<void> {
  if (!sameOrigin(request)) {
    throw new ApiRefusal("forbidden", "Requests must come from this site");
  }
  const context: PluginContext = {
    ...(await plugins.placeOf(user)),
    plugins,
    user,
    connections,
    open,
    store,
  };
  if (path !== "/api/plugins") {
    await servePluginFile(context, request, response, path);
    return;
  }
  if (request.method === "POST") {
    const action = await readJson(
      request,
      pluginRequestSchema,
      maxPluginBodyBytes,
    );
    if (action.action === "storage") {
      await answerPluginStorage(context, action, response);
      return;
    }
    if (action.action === "review") {
      sendJson(response, plugins.review(user, action.proposal));
      return;
    }
    if (action.action === "report") {
      await plugins.reported(user, action);
      sendJson(response, {});
      return;
    }
    await changePlugins(context, action);
  } else if (request.method !== "GET") {
    return missing();
  }
  sendJson(response, await listPlugins(context.folder));
}
