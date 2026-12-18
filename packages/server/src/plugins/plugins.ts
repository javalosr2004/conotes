import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import type {
  InstalledPlugin,
  PluginUses,
  ProposedFiles,
} from "@conotes/protocol";
import { ApiRefusal } from "../http/apiMessages";
import {
  inTurn,
  listPlugins,
  loadPlugin,
  pluginFile,
  savePlugin,
} from "./savedPlugins";
import type { PluginPlace, SavedPlugin } from "./savedPlugins";

export type PluginBundle = SavedPlugin["bundle"];

const startWaitMs = 15_000;

export type StartReport = { error: string | null } | "unheard" | "off";

export type ProposalAnswer =
  | { kind: "installed"; started: Promise<StartReport> }
  | { kind: "dismissed" }
  | { kind: "failed"; error: string }
  | { kind: "ended" };

interface Proposal {
  turnId: string;
  user: string;
  bundle: PluginBundle;
  replaces: SavedPlugin | null;
  settle: (answer: ProposalAnswer) => void;
}

export class Plugins {
  private readonly proposals = new Map<string, Proposal>();
  private readonly starts = new Map<string, (report: StartReport) => void>();
  private readonly errors = new Map<
    string,
    { revision: string; error: string }
  >();

  constructor(
    private readonly options: {
      home: string;
      folderPerPerson: boolean;
      webAppFolder: string;
      startWaitMs?: number;
    },
  ) {}

  async placeOf(user: string): Promise<PluginPlace> {
    const { home, folderPerPerson } = this.options;
    await mkdir(home, { recursive: true, mode: 0o700 });
    const base = await realpath(home);
    const folder = join(base, "plugins", ...(folderPerPerson ? [user] : []));
    return { base, folder };
  }

  guide(): Promise<string> {
    return readFile(
      join(this.options.webAppFolder, "plugin-guide.txt"),
      "utf8",
    );
  }

  async list(
    user: string,
  ): Promise<(InstalledPlugin & { error: string | null })[]> {
    const { folder } = await this.placeOf(user);
    return (await listPlugins(folder)).map((plugin) => {
      const last = this.errors.get(`${user}/${plugin.manifest.id}`);
      const current = plugin.root.endsWith(`/${last?.revision ?? ""}/`);
      return { ...plugin, error: current ? (last?.error ?? null) : null };
    });
  }

  async usesOf(user: string): Promise<PluginUses[]> {
    return (await this.list(user)).flatMap(({ enabled, manifest }) => {
      const { name, blocks = [], inline = [] } = manifest;
      return enabled && blocks.length + inline.length > 0
        ? [{ name, blocks, inline }]
        : [];
    });
  }

  async load(user: string, id: string): Promise<SavedPlugin | null> {
    return loadPlugin((await this.placeOf(user)).folder, id);
  }

  async install(
    user: string,
    bundle: PluginBundle,
    staysOn: (current: SavedPlugin | null) => boolean = () => true,
  ): Promise<{ revision: string; enabled: boolean }> {
    const place = await this.placeOf(user);
    const { id } = bundle.manifest;
    const revision = randomBytes(32).toString("hex");
    return inTurn(pluginFile(place.folder, id), async () => {
      const enabled = staysOn(await loadPlugin(place.folder, id));
      await savePlugin(place, id, { bundle, revision, enabled });
      return { revision, enabled };
    });
  }

  removed(user: string, id: string): void {
    this.errors.delete(`${user}/${id}`);
  }

  propose(proposed: Omit<Proposal, "settle">): {
    proposalId: string;
    answer: Promise<ProposalAnswer>;
  } {
    const proposalId = randomUUID();
    const answer = new Promise<ProposalAnswer>((settle) => {
      this.proposals.set(proposalId, { ...proposed, settle });
    });
    return { proposalId, answer };
  }

  waiting(turnId: string): boolean {
    return [...this.proposals.values()].some((item) => item.turnId === turnId);
  }

  turnEnded(turnId: string): void {
    for (const [proposalId, proposal] of this.proposals) {
      if (proposal.turnId !== turnId) continue;
      this.proposals.delete(proposalId);
      proposal.settle({ kind: "ended" });
    }
  }

  review(user: string, proposalId: string): ProposedFiles {
    const { bundle, replaces } = this.proposalOf(user, proposalId);
    const before = new Map(
      replaces?.bundle.files.map(({ path, data }) => [path, data]),
    );
    return {
      files: bundle.files.map((file) => {
        const old = before.get(file.path);
        const change =
          old === undefined ? "new" : old === file.data ? "same" : "changed";
        return { ...file, change };
      }),
    };
  }

  async answer(
    user: string,
    proposalId: string,
    install: boolean,
  ): Promise<void> {
    const proposal = this.proposalOf(user, proposalId);
    this.proposals.delete(proposalId);
    if (!install) {
      proposal.settle({ kind: "dismissed" });
      return;
    }
    try {
      const { bundle, replaces } = proposal;
      const { revision, enabled } = await this.install(
        user,
        bundle,
        (current) => {
          if (current?.revision !== replaces?.revision) {
            throw new ApiRefusal(
              "conflict",
              "The installed plugin changed after this was proposed. Ask the agent to propose it again.",
            );
          }
          return current?.enabled ?? true;
        },
      );
      const started = enabled
        ? this.startOf(revision)
        : Promise.resolve("off" as const);
      proposal.settle({ kind: "installed", started });
    } catch (error) {
      proposal.settle({
        kind: "failed",
        error:
          error instanceof ApiRefusal
            ? error.message
            : "CoNotes could not save the plugin.",
      });
      throw error;
    }
  }

  async reported(
    user: string,
    report: { id: string; revision: string; error: string | null },
  ): Promise<void> {
    const { id, revision, error } = report;
    if ((await this.load(user, id))?.revision !== revision) return;
    if (error !== null) this.errors.set(`${user}/${id}`, { revision, error });
    this.starts.get(revision)?.({ error });
  }

  private startOf(revision: string): Promise<StartReport> {
    return new Promise((resolve) => {
      const settle = (report: StartReport): void => {
        clearTimeout(timer);
        this.starts.delete(revision);
        resolve(report);
      };
      const timer = setTimeout(() => {
        settle("unheard");
      }, this.options.startWaitMs ?? startWaitMs);
      timer.unref();
      this.starts.set(revision, settle);
    });
  }

  private proposalOf(user: string, proposalId: string): Proposal {
    const proposal = this.proposals.get(proposalId);
    if (proposal?.user !== user) {
      throw new ApiRefusal(
        "not-found",
        "This plugin was already answered, or the agent's turn ended.",
      );
    }
    return proposal;
  }
}
