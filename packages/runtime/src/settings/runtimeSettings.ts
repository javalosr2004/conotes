import { randomUUID } from "node:crypto";
import { unwatchFile, watchFile } from "node:fs";
import { hostname } from "node:os";
import { join, resolve } from "node:path";
import {
  defaultAgentHandoffs,
  runtimeSettingsFileSchema,
} from "@conotes/protocol";
import type {
  JoinedServerSettings,
  JoinedServerSettingsChange,
  RuntimeChange,
  RuntimeSettingsFile,
} from "@conotes/protocol";
import { changeJsonFile, readJsonFile } from "./jsonFile";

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

function newSettings(): RuntimeSettingsFile {
  return {
    id: randomUUID(),
    name: computerName(),
    permissionDefault: "ask",
    agentHandoffs: defaultAgentHandoffs,
    servers: {},
    maxTurns: 4,
    disabled: [],
    custom: [],
  };
}

export async function loadSettings(home: string): Promise<RuntimeSettingsFile> {
  const path = settingsPath(home);
  return (
    (await readJsonFile(path, runtimeSettingsFileSchema)) ??
    changeJsonFile(path, runtimeSettingsFileSchema, (current) => {
      const file = current ?? newSettings();
      return { file, result: file };
    })
  );
}

export function changedSettings(
  settings: RuntimeSettingsFile,
  change: Exclude<
    RuntimeChange,
    { kind: "agent.install" | "agent.options" | "members" | "agents.check" }
  >,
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
    case "handoffs":
      return { ...settings, agentHandoffs: change.agentHandoffs };
  }
}

export const joinedServerDefaults: JoinedServerSettings = {
  permissionDefault: "ask",
  agentHandoffs: defaultAgentHandoffs,
  membersUnlimited: false,
  shared: false,
};

const loaded = new Map<string, Promise<ComputerSettings>>();

export class ComputerSettings {
  private queue: Promise<void> = Promise.resolve();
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
      const { permissionDefault, agentHandoffs, membersUnlimited, shared } =
        this.settings.servers[server] ?? joinedServerDefaults;
      return { permissionDefault, agentHandoffs, membersUnlimited, shared };
    }
    const { permissionDefault, agentHandoffs } = this.settings;
    return {
      permissionDefault,
      agentHandoffs,
      membersUnlimited: false,
      shared: false,
    };
  }

  allowedHere(team: string): JoinedServerSettings {
    return { ...this.allowedFor(team), shared: false, membersUnlimited: false };
  }

  changeHere(
    team: string | undefined,
    change: Parameters<typeof changedSettings>[1],
  ): Promise<void> {
    if (team !== undefined && change.kind === "permissions") {
      const { permissionDefault } = change;
      return this.changeServer(team, { permissionDefault });
    }
    if (team !== undefined && change.kind === "handoffs") {
      const { agentHandoffs } = change;
      return this.changeServer(team, { agentHandoffs });
    }
    return this.change((settings) => changedSettings(settings, change));
  }

  change(
    update: (settings: RuntimeSettingsFile) => RuntimeSettingsFile,
  ): Promise<void> {
    return this.inOrder(async () => {
      this.adopt(
        await changeJsonFile(
          settingsPath(this.home),
          runtimeSettingsFileSchema,
          (current) => {
            const file = update(current ?? this.settings);
            return { file, result: file };
          },
        ),
      );
    });
  }

  changeServer(
    server: string,
    change: JoinedServerSettingsChange,
  ): Promise<void> {
    return this.change((settings) => {
      const known = settings.servers[server] ?? joinedServerDefaults;
      return {
        ...settings,
        servers: {
          ...settings.servers,
          [server]: {
            ...known,
            permissionDefault:
              change.permissionDefault ?? known.permissionDefault,
            agentHandoffs: change.agentHandoffs ?? known.agentHandoffs,
            membersUnlimited: change.membersUnlimited ?? known.membersUnlimited,
            shared: change.shared ?? known.shared,
          },
        },
      };
    });
  }

  setMode(server: string, mode: "local" | "remote"): Promise<void> {
    return this.change((settings) => {
      const known: RuntimeSettingsFile["servers"][string] =
        settings.servers[server] ?? joinedServerDefaults;
      const switched = (known.mode ?? "remote") !== mode;
      return {
        ...settings,
        servers: {
          ...settings.servers,
          [server]: {
            ...known,
            ...(switched ? { shared: false, membersUnlimited: false } : {}),
            mode,
          },
        },
      };
    });
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    if (this.listeners.size === 1) {
      watchFile(
        settingsPath(this.home),
        { interval: 500, persistent: false },
        this.fileChanged,
      );
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        unwatchFile(settingsPath(this.home), this.fileChanged);
      }
    };
  }

  private readonly fileChanged = (): void => {
    this.inOrder(async () => {
      const read = await readJsonFile(
        settingsPath(this.home),
        runtimeSettingsFileSchema,
      );
      if (read !== null) this.adopt(read);
    }).catch((error: unknown) => {
      console.error("Kept the settings this computer had", error);
    });
  };

  private inOrder(run: () => Promise<void>): Promise<void> {
    const next = this.queue.catch(() => undefined).then(run);
    this.queue = next;
    return next;
  }

  private adopt(settings: RuntimeSettingsFile): void {
    if (JSON.stringify(settings) === JSON.stringify(this.settings)) return;
    this.settings = settings;
    for (const listener of [...this.listeners]) listener();
  }
}
