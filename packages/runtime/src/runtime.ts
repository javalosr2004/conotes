import type { StopReason } from "@agentclientprotocol/sdk";
import type {
  RuntimeChange,
  RuntimeKeyFile,
  RuntimeSettingsFile,
  RuntimeStatus,
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import { errorText } from "./agents/agentHost";
import { AgentHosts } from "./agents/agentHosts";
import { SignIns } from "./agents/signIns";
import { installAdapter, resolveAgents } from "./agents/agentStates";
import type {
  AgentOptions,
  AgentProblem,
  ResolvedAgent,
} from "./agents/agentStates";
import { catalog as defaultCatalog } from "./agents/catalog";
import type { CatalogAgent } from "./agents/catalog";
import {
  changedSettings,
  loadSettings,
  saveSettings,
} from "./settings/runtimeSettings";
import { localKeyPair } from "./settings/runtimeKey";
import { ConotesMcp } from "./tools/conotesMcp";
import type { ToolBridge } from "./tools/toolBridge";
import { callConotesTool } from "./tools/conotesTools";
import type { ToolResult } from "./tools/conotesTools";
import { promptText, systemPrompt } from "./turns/turnPrompt";
import { rejectionNote, TurnRun } from "./turns/turnRun";
import type { Mirror } from "./mirror/mirror";
import { withMirror } from "./mirror/personMirrors";
import type { PersonMirrors } from "./mirror/personMirrors";
import { holdToAsking, modeChoiceOf } from "./agents/askingMode";
import type { ModeChoice } from "./agents/askingMode";
import { configureSession, openSession } from "./turns/openSession";
import { attributeToTurns } from "./turns/turnWrites";
import { watchFolder } from "./watch/watchFolder";
import { listFolder } from "./folders/listFolder";
import type { FileReport, FolderWatcher } from "./watch/watchFolder";

type TurnStart = Extract<ServerToRuntimeMessage, { type: "turn.start" }>;

export interface RuntimeOptions {
  folder: string;
  home: string;
  send: (message: RuntimeToServerMessage) => void;
  toolBridge: ToolBridge;
  catalog?: readonly CatalogAgent[];
  id?: string;
  mirror?: Mirror;
  people?: PersonMirrors;
  keys?: RuntimeKeyFile;
  signInTimeoutMs?: number;
  signInRetryMs?: number;
}

interface Place {
  folder: string;
  watcher: FolderWatcher | null;
  mirror: string | undefined;
}

interface ChatSession {
  agent: string;
  sessionId: string | null;
  notes: string[];
}

export class Runtime {
  private readonly hosts: AgentHosts;
  private readonly signIns: SignIns;
  private readonly chats = new Map<string, ChatSession>();
  private readonly turns = new Map<string, TurnRun>();
  private readonly problems = new Map<string, AgentProblem>();
  private readonly learned = new Map<string, AgentOptions>();
  private readonly sessionModes = new Map<string, ModeChoice | null>();
  private agents: ResolvedAgent[] = [];
  private watcher: FolderWatcher | null = null;
  private tools: ConotesMcp | null = null;
  private closed = false;

  private constructor(
    private settings: RuntimeSettingsFile,
    private readonly options: RuntimeOptions,
    private readonly catalog: readonly CatalogAgent[],
    private readonly keys: RuntimeKeyFile,
  ) {
    this.hosts = new AgentHosts({
      commandOf: (agent) =>
        this.agents.find((item) => item.status.id === agent)?.command,
      stopped: (agent) => {
        this.tools?.forget({ agent });
      },
    });
    this.signIns = new SignIns({
      runtimeId: () => this.id,
      privateKey: keys.privateKey,
      timeoutMs: options.signInTimeoutMs ?? 10 * 60_000,
      retryMs: options.signInRetryMs ?? 30_000,
      host: (agent) => this.hosts.get(agent),
      methods: (agent) => this.hosts.signInMethods(agent),
      changed: () => {
        this.report();
      },
      signedIn: async (agent) => {
        if (this.problems.get(agent)?.state === "needs-sign-in") {
          this.problems.delete(agent);
        }
        await this.refresh();
      },
    });
  }

  static async start(options: RuntimeOptions): Promise<Runtime> {
    const runtime = new Runtime(
      await loadSettings(options.home),
      options,
      options.catalog ?? defaultCatalog,
      options.keys ?? (await localKeyPair(options.home)),
    );
    const report = (mirror: string | undefined, file: FileReport): void => {
      const turns = [...runtime.turns.values()].filter(
        (turn) => turn.mirror === mirror,
      );
      for (const message of attributeToTurns(file, turns)) {
        runtime.options.send(withMirror(message, mirror));
      }
    };
    const owners = (file: FileReport): void => {
      report(undefined, file);
    };
    runtime.watcher =
      options.mirror?.reportingTo(owners) ??
      (await watchFolder(options.folder, owners));
    await options.people?.reportingTo(report).restore();
    runtime.tools = await ConotesMcp.start((chatId, name, input) =>
      runtime.callTool(chatId, name, input),
    );
    await runtime.refresh();
    runtime.hello();
    return runtime;
  }

  get id(): string {
    return this.options.id ?? this.settings.id;
  }

  hello(): void {
    this.options.send({
      v: 1,
      type: "runtime.hello",
      runtimeId: this.id,
      publicKey: this.keys.publicKey,
      status: this.status(),
    });
  }

  status(): RuntimeStatus {
    return {
      name: this.settings.name,
      local: this.options.mirror === undefined,
      folder: this.options.folder,
      permissionDefault: this.settings.permissionDefault,
      membersUnlimited: this.settings.membersUnlimited,
      maxTurns: this.settings.maxTurns,
      agents: this.agents.map((agent) => this.signIns.describe(agent.status)),
    };
  }

  receive(message: ServerToRuntimeMessage): void {
    switch (message.type) {
      case "turn.start":
        void this.runTurn(message);
        return;
      case "turn.cancel":
        this.cancel(message.chatId, message.turnId);
        return;
      case "chat.deleted":
        this.chats.delete(message.chatId);
        this.tools?.forget({ chatId: message.chatId });
        return;
      case "permission.answer":
        this.turns
          .get(message.turnId)
          ?.answerPermission(message.requestId, message.optionId);
        return;
      case "question.answer":
        this.turns
          .get(message.turnId)
          ?.answerQuestion(message.questionId, message.answer);
        return;
      case "edit.opened":
        this.turns.get(message.turnId)?.longEdit.opened(message.editId, null);
        return;
      case "edit.refused":
        this.turns
          .get(message.turnId)
          ?.longEdit.opened(message.editId, message.error);
        return;
      case "comment.acted":
        this.turns.get(message.turnId)?.commentActed(message);
        return;
      case "file.result": {
        const turn = this.turns.get(message.by.turnId);
        if (turn !== undefined) turn.fileResult(message);
        else if (message.result.kind === "rejected") {
          this.chat(message.by.chatId).notes.push(
            rejectionNote(message.path, message.result.reason),
          );
        }
        return;
      }
      case "runtime.configure":
        void this.configure(message.change);
        return;
      case "file.update":
      case "file.listed":
      case "mirror.caughtUp":
        if (message.mirror === undefined) this.watcher?.serverWrote(message);
        else this.options.people?.serverWrote(message.mirror, message);
        return;
      case "mirror.drop":
        this.cancelWhere((turn) => turn.mirror === message.mirror);
        void this.options.people?.drop(message.mirror);
        return;
      case "agent.signIn":
        void this.signIns.start(message.agent, message.methodId);
        return;
      case "agent.signInSecret":
        void this.signIns.secret(
          message.agent,
          message.requestId,
          message.sealed,
        );
        return;
      case "agent.signInCancel":
        this.signIns.cancel(message.agent);
        return;
      case "folders.list":
        void listFolder(message.request, this.options.home).then((answer) => {
          this.options.send({
            v: 1,
            type: "folders.listed",
            requestId: message.requestId,
            answer,
          });
        });
        return;
    }
  }

  async callTool(
    chatId: string,
    name: string,
    input: unknown,
  ): Promise<ToolResult> {
    const turn = [...this.turns.values()].find(
      (running) => running.chatId === chatId,
    );
    if (turn === undefined) {
      return { text: "No turn is running in this chat.", isError: true };
    }
    return callConotesTool(turn, turn.folder, name, input);
  }

  async settled(): Promise<void> {
    await this.watcher?.settled();
    await this.options.people?.settled();
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const turn of this.turns.values()) turn.cancel();
    this.signIns.close();
    this.watcher?.close();
    await this.options.people?.close();
    await this.tools?.close();
    await this.hosts.close();
  }

  private chat(chatId: string): ChatSession {
    const existing = this.chats.get(chatId);
    if (existing !== undefined) return existing;
    const created: ChatSession = { agent: "", sessionId: null, notes: [] };
    this.chats.set(chatId, created);
    return created;
  }

  private async refresh(): Promise<void> {
    this.agents = await resolveAgents(
      this.catalog,
      this.settings,
      this.options.home,
      this.problems,
      this.learned,
    );
  }

  private async announce(): Promise<void> {
    await this.refresh();
    this.report();
  }

  private report(): void {
    if (this.closed) return;
    this.options.send({ v: 1, type: "runtime.status", status: this.status() });
  }

  private needsSignIn(agent: string): void {
    if (this.problems.get(agent)?.state === "needs-sign-in") return;
    this.signIns.forgetEnded(agent);
    const name =
      this.agents.find((item) => item.status.id === agent)?.status.name ??
      agent;
    this.setProblem(
      agent,
      this.hosts.signInMethods(agent).length > 0
        ? { state: "needs-sign-in" }
        : {
            state: "needs-sign-in",
            message: `Sign in to ${name} in a terminal on this computer, then try again`,
          },
    );
  }

  private setProblem(agent: string, problem: AgentProblem | null): void {
    if (problem === null) this.problems.delete(agent);
    else this.problems.set(agent, problem);
    void this.announce();
  }

  private async configure(change: RuntimeChange): Promise<void> {
    if (change.kind === "agent.install") {
      await this.install(change.agent);
      return;
    }
    if (change.kind === "agent.remove") await this.hosts.stop(change.agent);
    this.settings = changedSettings(this.settings, change);
    await saveSettings(this.options.home, this.settings);
    if (change.kind === "members" && !change.unlimited) {
      this.cancelWhere((turn) => turn.mirror !== undefined && !turn.confined);
    }
    await this.announce();
  }

  private async install(agent: string): Promise<void> {
    const entry = this.catalog.find((item) => item.id === agent);
    if (entry?.adapter === undefined) return;
    this.setProblem(agent, { state: "installing" });
    try {
      await installAdapter(this.options.home, entry.adapter.package);
      this.setProblem(agent, null);
    } catch (error) {
      this.setProblem(agent, {
        state: "failed",
        message: `The install failed: ${errorText(error)}`.slice(0, 2000),
      });
    }
  }

  private async placeOf(mirror: string | undefined): Promise<Place> {
    if (mirror === undefined) {
      return { folder: this.options.folder, watcher: this.watcher, mirror };
    }
    if (this.options.people === undefined) {
      throw new Error("This computer keeps no mirrors for other people");
    }
    const opened = await this.options.people.open(mirror);
    return { folder: opened.folder, watcher: opened, mirror };
  }

  private async runTurn(message: TurnStart): Promise<void> {
    const { chatId, turnId } = message;
    const place = await this.placeOf(message.mirror).catch((error: unknown) => {
      this.options.send({
        v: 1,
        chatId,
        turnId,
        type: "turn.ended",
        result: { kind: "failed", error: errorText(error) },
      });
      return null;
    });
    if (place === null) return;
    const { watcher } = place;
    const chat = this.chat(message.chatId);
    const turn = new TurnRun(chatId, turnId, {
      folder: place.folder,
      mirror: place.mirror,
      confined: place.mirror !== undefined && !this.settings.membersUnlimited,
      send: (sent) => {
        this.options.send(withMirror(sent, place.mirror));
      },
      permissionDefault: () => this.settings.permissionDefault,
      runtimeWrote: (path, content) =>
        watcher?.runtimeWrote(path, content) ?? { version: null },
      writing: (write) => (watcher === null ? write() : watcher.writing(write)),
      notes: chat.notes,
    });
    this.turns.set(message.turnId, turn);
    try {
      await watcher?.ready();
      const stopReason = await this.promptTurn(message, turn);
      turn.finish();
      await this.settled();
      this.options.send({
        ...turn.address(),
        type: "turn.ended",
        result: { kind: "finished", stopReason },
      });
    } catch (error) {
      turn.finish();
      await this.settled().catch(() => undefined);
      this.options.send({
        ...turn.address(),
        type: "turn.ended",
        result: { kind: "failed", error: errorText(error).slice(0, 5000) },
      });
    } finally {
      this.turns.delete(message.turnId);
    }
  }

  private async promptTurn(
    message: TurnStart,
    turn: TurnRun,
  ): Promise<StopReason> {
    const agent = message.agent.agent;
    const entry = this.catalog.find((item) => item.id === agent);
    const meta =
      message.mirror === undefined ? {} : (entry?.sessionMetaForOthers ?? {});
    const signedIn = <T>(work: () => Promise<T>): Promise<T | null> =>
      this.signIns.untilSignedIn(agent, turn.cancelSignal, work, () => {
        this.needsSignIn(agent);
      });
    const opened = await signedIn(async () => {
      const host = await this.hosts.get(agent);
      const tools = () =>
        this.tools?.serversFor(
          host,
          { chatId: message.chatId, agent: message.agent.agent },
          this.options.toolBridge,
        ) ?? [];
      const resume = message.resume?.sessionId ?? null;
      return {
        host,
        session: await openSession(host, resume, turn, tools, meta),
      };
    });
    if (opened === null) return "cancelled";
    const { host, session } = opened;
    const chat = this.chat(message.chatId);
    chat.agent = agent;
    chat.sessionId = session.sessionId;
    const problem = this.problems.get(agent);
    if (problem !== undefined && problem.state !== "installing") {
      this.setProblem(agent, null);
    }
    await configureSession(host, session, message.agent, (options) => {
      this.learned.set(agent, options);
      void this.announce();
    });
    const modes =
      session.configOptions.length > 0 || session.modes !== null
        ? modeChoiceOf(session)
        : (this.sessionModes.get(session.sessionId) ?? null);
    this.sessionModes.set(session.sessionId, modes);
    if (turn.confined) {
      await holdToAsking(host, session.sessionId, modes, entry);
    }
    this.options.send({
      ...turn.address(),
      type: "session.ready",
      sessionId: session.sessionId,
      resumed: session.resumed,
    });
    if (turn.cancelled) return "cancelled";
    const prompt =
      (session.resumed ? "" : systemPrompt(!host.streamsToolInput)) +
      turn.takeNotes() +
      promptText(message.input);
    return (
      (await signedIn(() => host.prompt(session.sessionId, prompt))) ??
      "cancelled"
    );
  }

  private cancelWhere(match: (turn: TurnRun) => boolean): void {
    for (const turn of [...this.turns.values()].filter(match)) {
      this.cancel(turn.chatId, turn.turnId);
    }
  }

  private cancel(chatId: string, turnId: string): void {
    const turn = this.turns.get(turnId);
    if (turn === undefined) return;
    turn.cancel();
    const sessionId = this.chats.get(chatId)?.sessionId ?? null;
    const host = this.hosts.running(this.chats.get(chatId)?.agent ?? "");
    if (sessionId === null || host === undefined) return;
    void host.then((ready) => ready.cancel(sessionId)).catch(() => undefined);
  }
}
