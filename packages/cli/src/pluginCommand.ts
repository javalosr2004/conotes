import { watch } from "node:fs";
import { lstat, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import {
  apiErrorSchema,
  pluginFilesSchema,
  pluginLimit,
  pluginListSchema,
} from "@conotes/protocol";
import type { Manifest } from "@conotes/protocol";
import { runningLocalApp } from "./home/localAddress";
import type { LocalAppConnection } from "./home/localAddress";
import { launchCommand } from "./start/launchCommand";
import { runUntilStopped } from "./start/terminal";

export const pluginUsage = `  conotes plugin new <folder>
      Creates a starter plugin folder with manifest.json, main.js and styles.css.
  conotes plugin dev <folder>
      Installs a plugin folder on the CoNotes running on this computer and
      reloads it in open tabs whenever a file changes.`;

export interface PackedPlugin {
  files: { path: string; data: string }[];
  manifest: Manifest;
}

export interface RunningPluginDev {
  manifest: Manifest;
  close: () => Promise<void>;
}

function slugFrom(folder: string): string {
  const cleaned = basename(resolve(folder))
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return cleaned === "" ? "my-plugin" : cleaned;
}

function titleFrom(id: string): string {
  return id
    .split("-")
    .filter((part) => part !== "")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

async function collectFiles(
  root: string,
  prefix: string,
  files: { path: string; data: string }[],
  state: { bytes: number },
): Promise<void> {
  const current = prefix === "" ? root : join(root, prefix);
  const entries = await readdir(current, { withFileTypes: true });
  entries.sort((left, right) => left.name.localeCompare(right.name));
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const relativePath = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    const full = join(root, relativePath);
    const info = await lstat(full);
    if (info.isSymbolicLink()) {
      throw new Error(
        `Plugin folders cannot contain symbolic links (${relativePath})`,
      );
    }
    if (info.isDirectory()) {
      await collectFiles(root, relativePath, files, state);
      continue;
    }
    if (!info.isFile()) {
      throw new Error(`Unsupported entry in plugin folder: ${relativePath}`);
    }
    if (files.length >= 200) {
      throw new Error("Choose up to 200 files totaling at most 5 MB.");
    }
    const content = await readFile(full);
    state.bytes += content.length;
    if (state.bytes > pluginLimit) {
      throw new Error("Choose up to 200 files totaling at most 5 MB.");
    }
    files.push({ path: relativePath, data: content.toString("base64") });
  }
}

export async function packPluginFolder(folder: string): Promise<PackedPlugin> {
  const root = resolve(folder);
  const info = await lstat(root).catch(() => null);
  if (info === null || !info.isDirectory() || info.isSymbolicLink()) {
    throw new Error(`Plugin folder not found: ${root}`);
  }
  const raw: { path: string; data: string }[] = [];
  await collectFiles(root, "", raw, { bytes: 0 });
  const parsed = pluginFilesSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid plugin folder");
  }
  return parsed.data;
}

async function pushBundle(
  app: LocalAppConnection,
  bundle: { path: string; data: string }[],
): Promise<void> {
  const response = await fetch(`${app.url}/api/plugins`, {
    method: "POST",
    headers: {
      "X-CoNotes-Key": app.key,
      Origin: app.url,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action: "install", bundle }),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const refusal = apiErrorSchema.safeParse(body);
    throw new Error(
      refusal.success
        ? refusal.data.message
        : `CoNotes refused the plugin (${String(response.status)})`,
    );
  }
  if (!pluginListSchema.safeParse(body).success) {
    throw new Error("Unexpected response from CoNotes");
  }
}

export async function createPluginStarter(folder: string): Promise<Manifest> {
  const root = resolve(folder);
  const manifestPath = join(root, "manifest.json");
  for (const name of ["manifest.json", "main.js", "styles.css"]) {
    const file = join(root, name);
    if ((await lstat(file).catch(() => null)) !== null) {
      throw new Error(`${file} already exists`);
    }
  }
  const id = slugFrom(root);
  const name = titleFrom(id);
  const manifest: Manifest = {
    id,
    name,
    version: "0.1.0",
    apiVersion: 1,
    description: "A personal CoNotes plugin.",
    main: "main.js",
    styles: "styles.css",
  };
  const mainSource = `export default function activate(app) {
  const stopCommand = app.commands.add({
    id: "hello",
    name: ${JSON.stringify(`Say hello (${name})`)},
    run() {
      app.ui.notice({
        title: ${JSON.stringify(name)},
        detail: \`Running in \${app.workspace.name}\`,
      });
    },
  });
  return () => {
    stopCommand();
  };
}
`;
  const stylesSource = `.${id}-panel {
  padding: 12px;
  color: var(--ink);
}
`;
  await mkdir(root, { recursive: true });
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  await writeFile(join(root, "main.js"), mainSource);
  await writeFile(join(root, "styles.css"), stylesSource);
  return manifest;
}

export async function startPluginDev(
  home: string,
  folder: string,
  options: {
    log?: (line: string) => void;
    error?: (line: string) => void;
  } = {},
): Promise<RunningPluginDev> {
  const log =
    options.log ??
    ((line: string) => {
      console.log(line);
    });
  const logError =
    options.error ??
    ((line: string) => {
      console.error(line);
    });
  const root = resolve(folder);
  const packed = await packPluginFolder(root);
  const app = await runningLocalApp(home);
  if (app === null) {
    throw new Error(
      `CoNotes is not running on this computer. Start it with: ${launchCommand()}`,
    );
  }
  log(
    `Installing "${packed.manifest.name}" (${packed.manifest.id} ${packed.manifest.version}) on CoNotes at ${app.url} as a development copy.`,
  );
  await pushBundle(app, packed.files);
  log(
    `Installed ${packed.manifest.id}. Watching ${root} for changes (Ctrl+C to stop).`,
  );

  let timer: NodeJS.Timeout | null = null;
  let running: Promise<void> = Promise.resolve();
  let stopped = false;

  const reload = (): void => {
    if (stopped) return;
    running = running.then(async () => {
      if (stopped) return;
      try {
        const next = await packPluginFolder(root);
        await pushBundle(app, next.files);
        log(`Reloaded ${next.manifest.id} (${next.manifest.version})`);
      } catch (error) {
        logError(error instanceof Error ? error.message : String(error));
      }
    });
  };

  const watcher = watch(root, { recursive: true }, () => {
    if (stopped) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      reload();
    }, 100);
  });

  return {
    manifest: packed.manifest,
    close: async () => {
      stopped = true;
      if (timer !== null) clearTimeout(timer);
      watcher.close();
      await running;
    },
  };
}

export async function pluginCommand(
  home: string,
  args: readonly string[],
): Promise<"done" | "usage"> {
  const [subcommand, folder, ...extra] = args;
  if (folder === undefined || extra.length > 0) return "usage";
  if (subcommand === "new") {
    const manifest = await createPluginStarter(folder);
    console.log(
      `Created plugin "${manifest.name}" (${manifest.id}) in ${resolve(folder)}`,
    );
    console.log(`Run: ${launchCommand()} plugin dev ${folder}`);
    return "done";
  }
  if (subcommand === "dev") {
    const dev = await startPluginDev(home, folder);
    runUntilStopped(dev.close);
    return "done";
  }
  return "usage";
}
