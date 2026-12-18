import { quotedText } from "@conotes/core";
import { handleTool, pluginFilesSchema, serverTools } from "@conotes/protocol";
import type { ServerToolHandler, ServerToolName } from "@conotes/protocol";
import { now } from "../chats/chatBook";
import type { AgentContext, RunningTurn } from "../agents/agentContext";
import { RequestError } from "../workspace/requestError";
import type { PluginBundle, Plugins, StartReport } from "./plugins";
import type { SavedPlugin } from "./savedPlugins";

type PluginToolName = Extract<ServerToolName, `${string}plugin${string}`>;

const shownLimit = 90_000;

function refuse(message: string): never {
  throw new RequestError("bad-message", message);
}

function textOf(data: string): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(
      Buffer.from(data, "base64"),
    );
  } catch {
    return null;
  }
}

async function installed(
  plugins: Plugins,
  turn: RunningTurn,
  id: string,
): Promise<SavedPlugin> {
  const saved = await plugins.load(turn.startedBy.userId, id);
  if (saved !== null) return saved;
  const known = (await plugins.list(turn.startedBy.userId)).map(
    (plugin) => plugin.manifest.id,
  );
  return refuse(
    `The person has no plugin with the id ${id}. ${known.length === 0 ? "They have none yet" : `They have ${known.join(", ")}`}.`,
  );
}

async function listText(plugins: Plugins, userId: string): Promise<string> {
  const list = await plugins.list(userId);
  if (list.length === 0) return "The person has no plugins.";
  return list
    .map(({ manifest, enabled, error }) =>
      [
        `${manifest.id}: ${quotedText(manifest.name)}, version ${quotedText(manifest.version)}, ${enabled ? "on" : "off"}.${manifest.description === undefined ? "" : ` ${quotedText(manifest.description)}`}`,
        ...(manifest.blocks ?? []).map(
          (use) =>
            `  Fenced ${use.language} block: ${quotedText(use.description)}`,
        ),
        ...(manifest.inline ?? []).map(
          (use) =>
            `  Inline ${quotedText(use.name)}: ${quotedText(use.description)}`,
        ),
        ...(error === null ? [] : [`  Last error: ${quotedText(error)}`]),
      ].join("\n"),
    )
    .join("\n")
    .slice(0, shownLimit);
}

function filesText(saved: SavedPlugin, path: string | undefined): string {
  const files = saved.bundle.files.filter(
    (file) => path === undefined || file.path === path,
  );
  if (files.length === 0) {
    return refuse(
      `There is no file ${path ?? ""}. The files are ${saved.bundle.files.map((file) => file.path).join(", ")}.`,
    );
  }
  let left = shownLimit;
  return files
    .map((file) => {
      const text = textOf(file.data);
      const size = `${String(Buffer.byteLength(file.data, "base64"))} bytes`;
      if (text === null) return `=== ${file.path} (${size}, not text)`;
      if (text.length > left && path === undefined) {
        return `=== ${file.path} (${size}, too long to show here: read it with path)`;
      }
      const shown = text.slice(0, left);
      left -= shown.length;
      const cut = shown.length < text.length ? ", only its beginning" : "";
      return `=== ${file.path} (${size}${cut})\n${shown}`;
    })
    .join("\n")
    .slice(0, 100_000);
}

function bundleFrom(
  sent: readonly { path: string; content: string }[],
  before: SavedPlugin | null,
): PluginBundle {
  const names = new Set(sent.map((file) => file.path));
  const kept = (before?.bundle.files ?? []).filter(
    (file) => !names.has(file.path),
  );
  const parsed = pluginFilesSchema.safeParse([
    ...kept,
    ...sent.map(({ path, content }) => ({
      path,
      data: Buffer.from(content, "utf8").toString("base64"),
    })),
  ]);
  if (parsed.success) return parsed.data;
  const [issue] = parsed.error.issues;
  const at = issue?.path[0];
  const file = typeof at === "number" ? sent[at - kept.length]?.path : null;
  return refuse(
    `Not offered to the person. ${file == null ? "" : `${file}: `}${issue?.message ?? "The files are not a plugin"}`,
  );
}

function startText(name: string, report: StartReport): string {
  if (report === "off") {
    return `The person accepted the update of ${name}, but they have turned the plugin off, so the new version is saved and not running. Only they can turn it on.`;
  }
  if (report === "unheard") {
    return `The person installed ${name}, but no open tab said whether it started. list_plugins shows an error if one reports it later.`;
  }
  return report.error === null
    ? `The person installed ${name} and it is running.`
    : `The person installed ${name}, but it failed to start: ${quotedText(report.error)}\nFix it and propose an update.`;
}

async function propose(
  context: AgentContext,
  plugins: Plugins,
  turn: RunningTurn,
  input: {
    files: { path: string; content: string }[];
    update?: string | undefined;
  },
): Promise<string> {
  const { userId } = turn.startedBy;
  const { chatId, turnId } = turn;
  if (!turn.attended) {
    refuse(
      "Nobody is here to approve a plugin: a job, a webhook or another agent started this turn. Say what you would propose, and propose it when the person writes to you in a chat.",
    );
  }
  const { update } = input;
  const before =
    update === undefined ? null : await installed(plugins, turn, update);
  const bundle = bundleFrom(input.files, before);
  const { id } = bundle.manifest;
  const name = quotedText(bundle.manifest.name);
  if (update !== undefined && update !== id) {
    refuse(
      `The manifest's id is ${id}, but the plugin to update is ${update}. Keep the id the same.`,
    );
  }
  if (update === undefined && (await plugins.load(userId, id)) !== null) {
    refuse(
      `The person already has a plugin with the id ${id}. To change it, read it with read_plugin and set update to ${id}. For another plugin, choose another id.`,
    );
  }
  if (turn.over) refuse("The turn ended.");
  if (plugins.waiting(turnId)) {
    refuse("The person has not answered the last plugin you proposed yet.");
  }
  const { proposalId, answer } = plugins.propose({
    turnId,
    user: userId,
    bundle,
    replaces: before,
  });
  await context.chats.append(chatId, {
    type: "plugin.proposed",
    turnId,
    at: now(),
    proposalId,
    manifest: bundle.manifest,
    replaces: before?.bundle.manifest.version ?? null,
  });
  const outcome = await answer;
  if (outcome.kind === "ended") return refuse("The turn ended.");
  await context.chats.append(chatId, {
    type: "plugin.answered",
    turnId,
    at: now(),
    proposalId,
    outcome: outcome.kind,
    ...(outcome.kind === "failed" ? { error: outcome.error } : {}),
  });
  switch (outcome.kind) {
    case "installed":
      return startText(name, await outcome.started);
    case "dismissed":
      return `The person dismissed ${name}. Nothing was installed. Ask what they want changed before you propose it again.`;
    case "failed":
      return refuse(`${name} was not installed: ${outcome.error}`);
  }
}

export function pluginTools(
  context: AgentContext,
): Record<PluginToolName, ServerToolHandler<RunningTurn>> {
  const here = (): Plugins =>
    context.plugins ?? refuse("This CoNotes does not run plugins.");
  return {
    plugin_guide: handleTool(serverTools.plugin_guide.input, () =>
      here().guide(),
    ),
    list_plugins: handleTool(serverTools.list_plugins.input, (turn) =>
      listText(here(), turn.startedBy.userId),
    ),
    read_plugin: handleTool(
      serverTools.read_plugin.input,
      async (turn, { id, path }) =>
        filesText(await installed(here(), turn, id), path),
    ),
    propose_plugin: handleTool(
      serverTools.propose_plugin.input,
      (turn, input) => propose(context, here(), turn, input),
    ),
  };
}
