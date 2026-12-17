import { randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import { runtimeSettingsFileSchema } from "@conotes/protocol";
import type { RuntimeChange, RuntimeSettingsFile } from "@conotes/protocol";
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
    membersUnlimited: false,
    maxTurns: 4,
    disabled: [],
    custom: [],
  };
  await saveSettings(home, created);
  return created;
}

export function changedSettings(
  settings: RuntimeSettingsFile,
  change: Exclude<RuntimeChange, { kind: "agent.install" }>,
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
    case "members":
      return { ...settings, membersUnlimited: change.unlimited };
  }
}
