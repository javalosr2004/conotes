import type { StopReason } from "@agentclientprotocol/sdk";
import type {
  JoinedServerSettings,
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
import { installCatalogAgent, resolveAgents } from "./agents/agentStates";
import { AgentProblems } from "./agents/agentProblems";
import type { AgentOptions, ResolvedAgent } from "./agents/agentStates";
import { catalog as defaultCatalog } from "./agents/catalog";
import type { CatalogAgent } from "./agents/catalog";
import { ComputerSettings, changedSettings } from "./settings/runtimeSettings";
import { localKeyPair } from "./settings/runtimeKey";
import { ConotesMcp } from "./tools/conotesMcp";
import type { ToolBridge } from "./tools/toolBridge";
import { callConotesTool } from "./tools/conotesTools";
import type { ToolResult } from "./tools/conotesTools";
import { promptText, systemPrompt } from "./turns/turnPrompt";
import { TurnRun } from "./turns/turnRun";
import { deliverToTurn } from "./turns/turnMessages";
import { placesShownFor } from "./places/placesAnswers";
import { forgetChatPlaces, turnPlaces, whereNote } from "./places/turnPlaces";
import type { RuntimePlaces, SessionWhere } from "./places/turnPlaces";
import type { Mirror } from "./mirror/mirror";
import { withMirror } from "./mirror/personMirrors";
import type { PersonMirrors } from "./mirror/personMirrors";
import { holdToAsking, modeChoiceOf } from "./agents/askingMode";
import type { ModeChoice } from "./agents/askingMode";
import { configureSession, openSession } from "./turns/openSession";
import { attributeToTurns } from "./turns/turnWrites";
import { watchFolder } from "./watch/watchFolder";
import type { FileReport, FolderWatcher } from "./watch/watchFolder";

type TurnStart = Extract<ServerToRuntimeMessage, { type: "turn.start" }>;

export interface RuntimeOptions {
  folder: string;
  home: string;
  send: (message: RuntimeToServerMessage) => void;
  toolBridge: ToolBridge;
  catalog?: readonly CatalogAgent[];
  id?: string;
  server?: string;
  localApp?: string;
  mirror?: Mirror;
  people?: PersonMirrors;
  keys?: RuntimeKeyFile;
  signInTimeoutMs?: number;
  signInRetryMs?: number;
  places?: RuntimePlaces;
}

interface Place {
  folder: string;
  watcher: FolderWatcher | null;
  mirror: string | undefined;
  where: SessionWhere;
  places: string[];
}

interface ChatSession {
  agent: string;
  sessionId: string | null;
  where: string;
  notes: string[];
}

export class Runtime {
  private readonly hosts: AgentHosts;
  private readonly signIns: SignIns;
  private readonly chats = new Map<string, ChatSession>();
  private readonly turns = new Map<string, TurnRun>();
  private readonly problems = new AgentProblems(() => {
    void this.announce();
  });
  private readonly learned = new Map<string, AgentOptions>();
  private readonly sessionModes = new Map<string, ModeChoice | null>();
  private readonly extraFolders = new Map<string, boolean>();
  private agents: ResolvedAgent[] = [];
  private watcher: FolderWatcher | null = null;
  private tools: ConotesMcp | null = null;
  private closed = false;
  private stopWatching: () => void = () => undefined;

  private constructor(
    private readonly computer: ComputerSettings,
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
        this.problems.signedIn(agent);
        await this.refresh();
      },
    });
  }

  static async start(options: RuntimeOptions): Promise<Runtime> {
    const runtime = new Runtime(
      await ComputerSettings.of(options.home),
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
    runtime.stopWatching = runtime.computer.onChange(() => {
      void runtime.settingsChanged();
    });
    runtime.hello();
    return runtime;
  }

  private get settings(): RuntimeSettingsFile {
    return this.computer.current;
  }

  private allowed(): JoinedServerSettings {
    return this.computer.allowedFor(this.options.server);
  }

  private async settingsChanged(): Promise<void> {
    if (!this.allowed().membersUnlimited) {
      this.cancelWhere((turn) => turn.mirror !== undefined && !turn.confined);
    }
    await this.announce();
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
    const { localApp } = this.options;
    return {
      name: this.settings.name,
      local: this.options.mirror === undefined,
      folder: this.options.folder,
      ...this.allowed(),
      ...(localApp === undefined ? {} : { localApp }),
      maxTurns: this.settings.maxTurns,
      agents: this.agents.map((agent) => {
        const extraFolders = this.extraFolders.get(agent.status.id);
        return {
          ...this.signIns.describe(agent.status),
          ...(extraFolders === undefined ? {} : { extraFolders }),
        };
      }),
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
        void forgetChatPlaces(this.options.places, message.chatId);
        return;
      case "permission.answer":
      case "question.answer":
      case "edit.opened":
      case "edit.refused":
      case "comment.acted":
      case "file.result":
        deliverToTurn(this.turns, message, (chatId, text) => {
          this.chat(chatId).notes.push(text);
        });
        return;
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
      case "agent.signInSecret":
      case "agent.signInCancel":
        this.signIns.receive(message);
        return;
      case "places.show":
        void placesShownFor(this.options.places, message).then(
          this.options.send,
        );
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
    this.stopWatching();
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
    const created = { agent: "", sessionId: null, where: "", notes: [] };
    this.chats.set(chatId, created);
    return created;
  }

  private async refresh(): Promise<void> {
    this.agents = await resolveAgents(
      this.catalog,
      this.settings,
      this.options.home,
      this.problems.known,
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

  private async configure(change: RuntimeChange): Promise<void> {
    const fromServer = this.options.server !== undefined;
    if (
      fromServer &&
      !["agent.install", "agent.enable"].includes(change.kind)
    ) {
      this.report();
      return;
    }
    if (change.kind === "agent.install") {
      const entry = this.catalog.find((item) => item.id === change.agent);
      await installCatalogAgent(this.options.home, entry, (problem) => {
        this.problems.set(change.agent, problem);
      });
      return;
    }
    if (change.kind === "members") return;
    if (change.kind === "agent.remove") await this.hosts.stop(change.agent);
    await this.computer.change((settings) => changedSettings(settings, change));
  }

  private async placeOf(message: TurnStart): Promise<Place> {
    const { mirror } = message;
    if (mirror !== undefined && this.options.people === undefined) {
      throw new Error("This computer keeps no mirrors for other people");
    }
    const opened =
      mirror === undefined ? null : await this.options.people?.open(mirror);
    const folder = opened?.folder ?? this.options.folder;
    const allowed = mirror === undefined || this.allowed().membersUnlimited;
    return {
      folder,
      watcher: opened ?? this.watcher,
      mirror,
      ...(await turnPlaces(
        allowed ? this.options.places : undefined,
        message,
        folder,
      )),
    };
  }

  private async runTurn(message: TurnStart): Promise<void> {
    const { chatId, turnId } = message;
    const place = await this.placeOf(message).catch((error: unknown) => {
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
      confined: place.mirror !== undefined && !this.allowed().membersUnlimited,
      places: place.places,
      send: (sent) => {
        this.options.send(withMirror(sent, place.mirror));
      },
      permissionDefault: () => this.allowed().permissionDefault,
      runtimeWrote: (path, content) =>
        watcher?.runtimeWrote(path, content) ?? { version: null },
      writing: (write) => (watcher === null ? write() : watcher.writing(write)),
      notes: chat.notes,
    });
    this.turns.set(message.turnId, turn);
    try {
      await watcher?.ready();
      const stopReason = await this.promptTurn(message, turn, place.where);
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
    where: SessionWhere,
  ): Promise<StopReason> {
    const agent = message.agent.agent;
    const entry = this.catalog.find((item) => item.id === agent);
    const meta =
      message.mirror === undefined ? {} : (entry?.sessionMetaForOthers ?? {});
    const signedIn = <T>(work: () => Promise<T>): Promise<T | null> =>
      this.signIns.untilSignedIn(agent, turn.cancelSignal, work, () => {
        const name = this.agents.find((item) => item.status.id === agent)
          ?.status.name;
        const fromTheWeb = this.hosts.signInMethods(agent).length > 0;
        if (this.problems.needsSignIn(agent, name ?? agent, fromTheWeb)) {
          this.signIns.forgetEnded(agent);
        }
      });
    const chat = this.chat(message.chatId);
    const whereKey = JSON.stringify(where);
    const opened = await signedIn(async () => {
      const host = await this.hosts.get(agent);
      this.capable(agent, host.extraFolders);
      const tools = () =>
        this.tools?.serversFor(
          host,
          { chatId: message.chatId, agent: message.agent.agent },
          this.options.toolBridge,
        ) ?? [];
      const resume = message.resume?.sessionId ?? null;
      return {
        host,
        session: await openSession(host, resume, turn, tools, meta, {
          where,
          moved: chat.where !== whereKey,
        }),
      };
    });
    if (opened === null) return "cancelled";
    const { host, session } = opened;
    chat.agent = agent;
    chat.sessionId = session.sessionId;
    chat.where = whereKey;
    this.problems.started(agent);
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
      whereNote(where, turn.folder) +
      turn.takeNotes() +
      promptText(message.input);
    return (
      (await signedIn(() => host.prompt(session.sessionId, prompt))) ??
      "cancelled"
    );
  }

  private capable(agent: string, extraFolders: boolean): void {
    if (this.extraFolders.get(agent) === extraFolders) return;
    this.extraFolders.set(agent, extraFolders);
    this.report();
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
