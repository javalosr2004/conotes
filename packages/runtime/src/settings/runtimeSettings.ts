import { randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { join, resolve } from "node:path";
import { runtimeSettingsFileSchema } from "@conotes/protocol";
import type {
  JoinedServerSettings,
  RuntimeChange,
  RuntimeSettingsFile,
} from "@conotes/protocol";
import { readJsonFile } from "./jsonFile";

export function conotesHome(home: string): string {
  return join(home, ".conotes");
}

function settingsPath(home: string): string {
  return join(conotesHome(home), "runtime.json");
}

function computerName(): string {
  const name = hostname()
    .replace(/\.local$/i, "")
    .trim();
  return name === "" ? "This computer" : name.slice(0, 200);
}

export async function saveSettings(
  home: string,
  settings: RuntimeSettingsFile,
): Promise<void> {
  await mkdir(conotesHome(home), { recursive: true });
  const temporary = `${settingsPath(home)}.${randomUUID()}`;
  await writeFile(temporary, `${JSON.stringify(settings, null, 2)}\n`);
  await rename(temporary, settingsPath(home));
}

export async function loadSettings(home: string): Promise<RuntimeSettingsFile> {
  const existing = await readJsonFile(
    settingsPath(home),
    runtimeSettingsFileSchema,
  );
  if (existing !== null) return existing;
  const created: RuntimeSettingsFile = {
    id: randomUUID(),
    name: computerName(),
    permissionDefault: "ask",
    servers: {},
    maxTurns: 4,
    disabled: [],
    custom: [],
  };
  await saveSettings(home, created);
  return created;
}

export function changedSettings(
  settings: RuntimeSettingsFile,
  change: Exclude<RuntimeChange, { kind: "agent.install" | "members" }>,
): RuntimeSettingsFile {
  switch (change.kind) {
    case "agent.enable":
      return {
        ...settings,
        disabled: change.enabled
          ? settings.disabled.filter((id) => id !== change.agent)
          : [...new Set([...settings.disabled, change.agent])],
      };
    case "agent.add":
      return {
        ...settings,
        custom: [
          ...settings.custom.filter((agent) => agent.id !== change.agent),
          { id: change.agent, name: change.name, command: change.command },
        ],
      };
    case "agent.remove":
      return {
        ...settings,
        custom: settings.custom.filter((agent) => agent.id !== change.agent),
      };
    case "permissions":
      return { ...settings, permissionDefault: change.permissionDefault };
  }
}

export const joinedServerDefaults: JoinedServerSettings = {
  permissionDefault: "ask",
  membersUnlimited: false,
  shared: false,
};

const loaded = new Map<string, Promise<ComputerSettings>>();

export class ComputerSettings {
  private writing: Promise<void> = Promise.resolve();
  private readonly listeners = new Set<() => void>();

  private constructor(
    private readonly home: string,
    private settings: RuntimeSettingsFile,
  ) {}

  static of(home: string): Promise<ComputerSettings> {
    const key = resolve(home);
    const known = loaded.get(key);
    if (known !== undefined) return known;
    const loading = loadSettings(home).then(
      (settings) => new ComputerSettings(home, settings),
    );
    loaded.set(key, loading);
    loading.catch(() => loaded.delete(key));
    return loading;
  }

  get current(): RuntimeSettingsFile {
    return this.settings;
  }

  allowedFor(server: string | undefined): JoinedServerSettings {
    if (server !== undefined) {
      return this.settings.servers[server] ?? joinedServerDefaults;
    }
    const { permissionDefault } = this.settings;
    return { permissionDefault, membersUnlimited: false, shared: false };
  }

  change(
    update: (settings: RuntimeSettingsFile) => RuntimeSettingsFile,
  ): Promise<void> {
    this.settings = update(this.settings);
    const saved = this.settings;
    this.writing = this.writing
      .catch(() => undefined)
      .then(() => saveSettings(this.home, saved));
    for (const listener of [...this.listeners]) listener();
    return this.writing;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
