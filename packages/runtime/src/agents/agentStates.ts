import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdir } from "node:fs/promises";
import { basename, delimiter, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import type { SessionConfigOption } from "@agentclientprotocol/sdk";
import type {
  AgentState,
  AgentStatus,
  RuntimeSettingsFile,
} from "@conotes/protocol";
import { conotesHome } from "../settings/runtimeSettings";
import type { AgentCommand, CatalogAgent } from "./catalog";

type Choice = AgentStatus["models"][number];

export interface AgentOptions {
  models: Choice[];
  defaultModel: string | null;
  efforts: Choice[];
  defaultEffort: string | null;
  commands?: AgentStatus["commands"];
}

export interface AgentProblem {
  state: "needs-sign-in" | "installing" | "failed";
  message?: string;
}

export interface ResolvedAgent {
  status: AgentStatus;
  command: AgentCommand | null;
}

async function executable(path: string): Promise<boolean> {
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export async function findProgram(name: string): Promise<string | null> {
  if (isAbsolute(name)) return (await executable(name)) ? name : null;
  for (const folder of (process.env.PATH ?? "").split(delimiter)) {
    if (folder === "") continue;
    const path = join(folder, name);
    if (await executable(path)) return path;
  }
  return null;
}

export function agentsFolder(home: string): string {
  return join(conotesHome(home), "agents");
}

async function findAdapter(home: string, bin: string): Promise<string | null> {
  const installed = join(agentsFolder(home), "node_modules", ".bin", bin);
  return (await executable(installed)) ? installed : findProgram(bin);
}

export function choicesOf(option: SessionConfigOption): Choice[] {
  if (option.type !== "select") return [];
  return option.options
    .flatMap((item) => ("group" in item ? item.options : [item]))
    .map((item) => ({
      id: item.value.slice(0, 200),
      name: item.name.trim().slice(0, 200) || item.value.slice(0, 200),
      ...(item.description
        ? { description: item.description.slice(0, 1000) }
        : {}),
    }));
}

export function optionsOf(configOptions: SessionConfigOption[]): AgentOptions {
  const model = configOptions.find((option) => option.category === "model");
  const effort = configOptions.find(
    (option) => option.category === "thought_level",
  );
  return {
    models: model === undefined ? [] : choicesOf(model),
    defaultModel:
      model?.type === "select" ? model.currentValue.slice(0, 200) : null,
    efforts: effort === undefined ? [] : choicesOf(effort),
    defaultEffort:
      effort?.type === "select" ? effort.currentValue.slice(0, 200) : null,
  };
}

interface Found {
  id: string;
  name: string;
  custom: boolean;
  installable: boolean;
  missing: string | null;
  command: AgentCommand | null;
  help: Pick<AgentStatus, "install" | "signInCommand">;
}

async function findCatalogAgent(
  entry: CatalogAgent,
  home: string,
): Promise<Found> {
  const found = await findProgram(entry.finds);
  const adapter =
    entry.adapter === undefined
      ? null
      : await findAdapter(home, entry.adapter.bin);
  const missing =
    found === null
      ? `Install ${entry.finds} on this computer`
      : entry.adapter !== undefined && adapter === null
        ? `Install the ${entry.name} adapter`
        : null;
  return {
    id: entry.id,
    name: entry.name,
    custom: false,
    installable: found !== null && entry.adapter !== undefined,
    missing,
    command:
      found === null || missing !== null ? null : entry.launch(found, adapter),
    help: {
      ...(entry.install === undefined ? {} : { install: entry.install }),
      ...(entry.signInCommand === undefined
        ? {}
        : { signInCommand: entry.signInCommand }),
    },
  };
}

async function findCustomAgent(
  entry: RuntimeSettingsFile["custom"][number],
): Promise<Found> {
  const [program = "", ...args] = entry.command;
  const found = await findProgram(program);
  return {
    id: entry.id,
    name: entry.name,
    custom: true,
    installable: false,
    missing: found === null ? `${basename(program)} was not found` : null,
    command: found === null ? null : { command: found, args, env: {} },
    help: {},
  };
}

function stateOf(
  found: Found,
  disabled: boolean,
  problem: AgentProblem | undefined,
): { state: AgentState; message?: string } {
  if (disabled) return { state: "off" };
  if (problem !== undefined) return problem;
  if (found.missing !== null) {
    return { state: "not-installed", message: found.missing };
  }
  return { state: "ready" };
}

export async function resolveAgents(
  catalog: readonly CatalogAgent[],
  settings: RuntimeSettingsFile,
  home: string,
  problems: ReadonlyMap<string, AgentProblem>,
  learned: ReadonlyMap<string, AgentOptions>,
): Promise<ResolvedAgent[]> {
  const replaced = new Set(settings.custom.map(({ id }) => id));
  const found = await Promise.all([
    ...catalog
      .filter(({ id }) => !replaced.has(id))
      .map((entry) => findCatalogAgent(entry, home)),
    ...settings.custom.map(findCustomAgent),
  ]);
  return found.map((agent) => {
    const { state, message } = stateOf(
      agent,
      settings.disabled.includes(agent.id),
      problems.get(agent.id),
    );
    const options = learned.get(agent.id);
    const status: AgentStatus = {
      id: agent.id,
      name: agent.name,
      state,
      ...(message === undefined ? {} : { message }),
      installable: agent.installable,
      custom: agent.custom,
      ...agent.help,
      models: options?.models ?? [],
      ...(options?.defaultModel == null
        ? {}
        : { defaultModel: options.defaultModel }),
      efforts: options?.efforts ?? [],
      ...(options?.defaultEffort == null
        ? {}
        : { defaultEffort: options.defaultEffort }),
      ...(options?.commands === undefined
        ? {}
        : { commands: options.commands }),
    };
    const runnable = state !== "off" && state !== "installing";
    return { status, command: runnable ? agent.command : null };
  });
}

export function agentsToCheck(
  agents: readonly ResolvedAgent[],
  catalog: readonly CatalogAgent[],
  signedOutToo: boolean,
): string[] {
  const reporting = new Set(
    catalog.filter((entry) => entry.reportsSignIn === true).map(({ id }) => id),
  );
  return agents
    .filter(
      ({ status, command }) =>
        command !== null &&
        (reporting.has(status.id) ||
          (signedOutToo && status.state === "needs-sign-in")),
    )
    .map(({ status }) => status.id);
}

export async function installAdapter(
  home: string,
  packageName: string,
): Promise<void> {
  const folder = agentsFolder(home);
  await mkdir(folder, { recursive: true });
  await promisify(execFile)(
    "npm",
    ["install", "--prefix", folder, "--no-audit", "--no-fund", packageName],
    { timeout: 10 * 60_000 },
  );
}

export async function installCatalogAgent(
  home: string,
  entry: CatalogAgent | undefined,
  setProblem: (problem: AgentProblem | null) => void,
): Promise<void> {
  if (entry?.adapter === undefined) return;
  setProblem({ state: "installing" });
  try {
    await installAdapter(home, entry.adapter.package);
    setProblem(null);
  } catch (error) {
    const said =
      error instanceof Error && "stderr" in error
        ? String(error.stderr)
            .split("\n")
            .filter((line) => !line.startsWith("npm warn"))
            .join("\n")
            .trim()
        : "";
    console.error(
      said === ""
        ? `Could not install ${entry.name}: ${String(error)}`
        : `Could not install ${entry.name}. npm said:\n${said}`,
    );
    setProblem({
      state: "failed",
      message: "The install failed. The terminal running CoNotes says why.",
    });
  }
}
