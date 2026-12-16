import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { join } from "node:path";
import { runtimeSettingsFileSchema } from "@conotes/protocol";
import type { RuntimeSettingsFile } from "@conotes/protocol";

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
  const text = await readFile(settingsPath(home), "utf8").catch(() => null);
  if (text !== null) {
    return runtimeSettingsFileSchema.parse(JSON.parse(text));
  }
  const created: RuntimeSettingsFile = {
    id: randomUUID(),
    name: computerName(),
    permissionDefault: "ask",
    maxTurns: 4,
    disabled: [],
    custom: [],
  };
  await saveSettings(home, created);
  return created;
}
