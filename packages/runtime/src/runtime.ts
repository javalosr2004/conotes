import type { StopReason } from "@agentclientprotocol/sdk";
import {
  changesFromServer,
  type JoinedServerSettings,
  type RuntimeChange,
  type RuntimeKeyFile,
  type RuntimeSettingsFile,
  type RuntimeStatus,
  type RuntimeToServerMessage,
  type ServerToRuntimeMessage,
} from "@conotes/protocol";
import { AgentHosts } from "./agents/agentHosts";
import { SignIns } from "./agents/signIns";
import {
  agentsToCheck,
  installCatalogAgent,
  resolveAgents,
  type ResolvedAgent,
} from "./agents/agentStates";
import { LearnedOptions } from "./agents/learnedOptions";
import { AgentProblems } from "./agents/agentProblems";
import { catalog as defaultCatalog, type CatalogAgent } from "./agents/catalog";
import { ComputerSettings, conotesHome } from "./settings/runtimeSettings";
import { localKeyPair } from "./settings/runtimeKey";
import { errorText } from "./sentErrors";
import { ConotesMcp } from "./tools/conotesMcp";
import type { ToolBridge } from "./tools/toolBridge";
import { callConotesTool, type ToolResult } from "./tools/conotesTools";
import { promptText, systemPrompt, turnNotes } from "./turns/turnPrompt";
import { watchedFiles } from "./turns/turnFiles";
import { TurnRun } from "./turns/turnRun";
import { deliverToTurn } from "./turns/turnMessages";
import { placesShownFor } from "./places/placesAnswers";
import {
  forgetChatPlaces,
  turnPlace,
  turnPlaceError,
  whereNote,
} from "./places/turnPlaces";
import type { RuntimePlaces, SessionWhere } from "./places/turnPlaces";
import type { Mirror } from "./mirror/mirror";
import { withMirror, type PersonMirrors } from "./mirror/personMirrors";
import { holdToAsking, modeChoiceOf } from "./agents/askingMode";
import type { ModeChoice } from "./agents/askingMode";
import { configureSession, openSession } from "./turns/openSession";
import { claimOf, reportToTurns } from "./turns/turnWrites";
import { ChatSessions } from "./turns/chatSessions";
import { watchFolder } from "./watch/watchFolder";
import { homeRelative } from "./settings/homeRelative";
import type { FolderWatcher } from "./watch/watchFolder";

type TurnStart = Extract<ServerToRuntimeMessage, { type: "turn.start" }>;

export interface RuntimeOptions {
  folder: string;
  home: string;
  send: (message: RuntimeToServerMessage) => void;
  toolBridge: ToolBridge;
  catalog?: readonly CatalogAgent[];
  id?: string;
  server?: string;
  localTeam?: string;
  localApp?: string;
  mirror?: Mirror;
  people?: PersonMirrors;
  keys?: RuntimeKeyFile;
  signInTimeoutMs?: number;
  signInRetryMs?: number;
  places?: RuntimePlaces;
}

export class Runtime {
  private readonly hosts: AgentHosts;
  private readonly signIns: SignIns;
  private readonly chats = new ChatSessions();
  private readonly turns = new Map<string, TurnRun>();
  private readonly problems: AgentProblems;
  private readonly learned = new LearnedOptions(() => this.announce());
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
    this.problems = new AgentProblems({
      home: options.home,
      changed: () => void this.announce(),
      signIns: () => this.signIns,
      nameOf: (agent) =>
        this.agents.find((item) => item.status.id === agent)?.status.name ??
        agent,
    });
    this.hosts = new AgentHosts({
      methods: this.problems.methods,
      commandOf: (agent) =>
        this.agents.find((item) => item.status.id === agent)?.command,
      sharedByChats: (agent) => this.entryOf(agent)?.sharedByChats === true,
      stopped: (which) => {
        this.tools?.forget(which);
      },
      signInChanged: (agent, state) => {
        this.problems.reported(agent, state);
        if (state !== "unauthenticated") this.signIns.retryNow(agent);
      },
      learned: this.learned,
      folder: options.folder,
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
    const turns = () => runtime.turns.values();
    const report = reportToTurns(turns, options.send);
    const owners = report.bind(null, undefined);
    runtime.watcher =
      options.mirror?.reportingTo(owners, claimOf(turns)) ??
      (await watchFolder(options.folder, owners, undefined, {
        reportsFolders: true,
      }));
    await options.people?.reportingTo(report).restore();
    runtime.tools = await ConotesMcp.start((chatId, name, input) =>
      runtime.callTool(chatId, name, input),
    );
    await runtime.refresh();
    runtime.stopWatching = runtime.computer.onChange(() => {
      void runtime.settingsChanged();
    });
    runtime.hello();
    void runtime.checkSignIns(false);
    return runtime;
  }

  private entryOf(agent: string): CatalogAgent | undefined {
    return this.catalog.find((entry) => entry.id === agent);
  }

  private get settings(): RuntimeSettingsFile {
    return this.computer.current;
  }

  private allowed(): JoinedServerSettings {
    const { localTeam, server } = this.options;
    return localTeam === undefined
      ? this.computer.allowedFor(server)
      : this.computer.allowedHere(localTeam);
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
    const { localApp, mirror, localTeam } = this.options;
    return {
      name: this.settings.name,
      local: mirror === undefined || localTeam !== undefined,
      folder: homeRelative(this.options.folder, this.options.home),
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
        this.hosts.chatDeleted(message.chatId);
        this.tools?.forget({ chatId: message.chatId });
        void forgetChatPlaces(this.options.places, message.chatId);
        return;
      case "permission.answer":
      case "question.answer":
      case "edit.opened":
      case "edit.refused":
      case "tool.result":
      case "file.result":
      case "turn.plugins":
      case "turn.postsReply":
        deliverToTurn(this.turns, message, this.chats);
        return;
      case "runtime.configure":
        void this.configure(message.change);
        return;
      case "pageEdit.result":
        return;
      case "file.update":
      case "file.listed":
      case "mirror.caughtUp":
        if (this.options.localTeam !== undefined) return;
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
    this.problems.close();
    this.watcher?.close();
    await this.options.people?.close();
    await this.tools?.close();
    await this.hosts.close();
  }

  private async refresh(): Promise<void> {
    this.agents = await resolveAgents(
      this.catalog,
      this.settings,
      this.options.home,
      this.problems.known,
      this.learned.known,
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
    const { server } = this.options;
    if (server !== undefined && !changesFromServer.includes(change.kind)) {
      this.report();
      return;
    }
    if (change.kind === "agent.options")
      return this.hosts.checkSignIns([change.agent]);
    if (change.kind === "agents.check") {
      await this.announce();
      await this.checkSignIns(true);
      return;
    }
    if (change.kind === "agent.install") {
      const entry = this.entryOf(change.agent);
      await installCatalogAgent(this.options.home, entry, (problem) => {
        this.problems.set(change.agent, problem);
      });
      return;
    }
    if (change.kind === "members") return;
    if (change.kind === "agent.remove") await this.hosts.stop(change.agent);
    await this.computer.changeHere(this.options.localTeam, change);
  }

  private async checkSignIns(signedOutToo: boolean): Promise<void> {
    await this.hosts.checkSignIns(
      agentsToCheck(this.agents, this.catalog, signedOutToo),
    );
  }

  private async runTurn(message: TurnStart): Promise<void> {
    const { chatId, turnId } = message;
    const place = await turnPlace(
      {
        folder: this.options.folder,
        watcher: this.watcher,
        people: this.options.people,
        places: this.options.places,
        unlimited: () => this.allowed().membersUnlimited,
      },
      message,
    ).catch((error: unknown) => {
      this.ended(message, { kind: "failed", error: turnPlaceError(error) });
      return null;
    });
    if (place === null) return;
    const { watcher } = place;
    const chat = this.chats.of(message.chatId);
    const turn = new TurnRun(chatId, turnId, {
      folder: place.folder,
      mirror: place.mirror,
      confined: place.confined,
      places: place.places,
      conotes: conotesHome(this.options.home),
      send: (sent) => {
        this.options.send(withMirror(sent, place.mirror));
      },
      permissionDefault: () => this.allowed().permissionDefault,
      ...watchedFiles(watcher, this.options.mirror !== undefined),
      notes: chat.notes,
    });
    this.turns.set(message.turnId, turn);
    try {
      await watcher?.ready();
      const stopReason = await this.promptTurn(message, turn, place.where);
      turn.finish();
      await this.settled();
      this.ended(message, { kind: "finished", stopReason });
    } catch (error) {
      turn.finish();
      await this.settled().catch(() => undefined);
      const said = errorText(error).slice(0, 5000);
      this.ended(message, { kind: "failed", error: said });
    } finally {
      this.turns.delete(message.turnId);
      this.hosts.turnEnded(message.agent.agent, chatId);
    }
  }

  private ended(
    { chatId, turnId }: TurnStart,
    result: Extract<RuntimeToServerMessage, { type: "turn.ended" }>["result"],
  ): void {
    this.options.send({ v: 1, type: "turn.ended", chatId, turnId, result });
  }

  private async promptTurn(
    message: TurnStart,
    turn: TurnRun,
    where: SessionWhere,
  ): Promise<StopReason> {
    const { agent } = message.agent;
    const entry = this.entryOf(agent);
    const meta =
      message.mirror === undefined ? {} : (entry?.sessionMetaForOthers ?? {});
    const signedIn = <T>(work: () => Promise<T>): Promise<T | null> =>
      this.signIns.untilSignedIn(agent, turn.cancelSignal, work, () => {
        if (this.problems.needsSignIn(agent)) this.signIns.forgetEnded(agent);
      });
    const chat = this.chats.of(message.chatId);
    const whereKey = JSON.stringify(where);
    const opened = await signedIn(async () => {
      const host = await this.hosts.get(agent, message.chatId);
      this.capable(agent, host.extraFolders);
      const tools = () =>
        this.tools?.serversFor(
          host,
          { chatId: message.chatId, agent },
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
      this.learned.learn(agent, options);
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
    const byTeam = this.options.localTeam !== undefined;
    const { input } = message;
    const notes = await turnNotes(chat, session, turn.folder, input, byTeam);
    if (turn.cancelled) return "cancelled";
    const prompt =
      (session.resumed ? "" : systemPrompt(!host.streamsToolInput)) +
      notes +
      whereNote(where, turn.folder) +
      turn.takeNotes() +
      promptText(message.input, chat.replyIsPosted);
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
    const { agent, sessionId } = this.chats.of(chatId);
    const host = this.hosts.running(agent, chatId);
    if (sessionId === null || host === undefined) return;
    void host.then((ready) => ready.cancel(sessionId)).catch(() => undefined);
  }
}
