import type { McpServer } from "@agentclientprotocol/sdk";
import type {
  AgentChoice,
  RuntimeChange,
  RuntimeSettingsFile,
  RuntimeStatus,
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import { AgentHost, errorText, isAuthRequired } from "./agents/agentHost";
import type { OpenedSession } from "./agents/agentHost";
import { installAdapter, optionsOf, resolveAgents } from "./agents/agentStates";
import type {
  AgentOptions,
  AgentProblem,
  ResolvedAgent,
} from "./agents/agentStates";
import { catalog as defaultCatalog } from "./agents/catalog";
import type { CatalogAgent } from "./agents/catalog";
import { loadSettings, saveSettings } from "./settings/runtimeSettings";
import { ConotesMcp } from "./tools/conotesMcp";
import { bridgeServer, type ToolBridge } from "./tools/toolBridge";
import { callConotesTool } from "./tools/conotesTools";
import type { ToolResult } from "./tools/conotesTools";
import { promptText, systemPrompt } from "./turns/turnPrompt";
import { rejectionNote, TurnRun } from "./turns/turnRun";
import type { Mirror } from "./mirror/mirror";
import { watchFolder } from "./watch/watchFolder";
import { attributeWrite } from "./watch/writeAttribution";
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
}

interface ChatSession {
  agent: string;
  sessionId: string | null;
  notes: string[];
}

export class Runtime {
  private readonly hosts = new Map<string, Promise<AgentHost>>();
  private readonly chats = new Map<string, ChatSession>();
  private readonly turns = new Map<string, TurnRun>();
  private readonly problems = new Map<string, AgentProblem>();
  private readonly learned = new Map<string, AgentOptions>();
  private agents: ResolvedAgent[] = [];
  private watcher: FolderWatcher | null = null;
  private tools: ConotesMcp | null = null;
  private closed = false;

  private constructor(
    private settings: RuntimeSettingsFile,
    private readonly options: RuntimeOptions,
    private readonly catalog: readonly CatalogAgent[],
  ) {}

  static async start(options: RuntimeOptions): Promise<Runtime> {
    const runtime = new Runtime(
      await loadSettings(options.home),
      options,
      options.catalog ?? defaultCatalog,
    );
    const report = (file: FileReport): void => {
      for (const message of runtime.attributed(file)) {
        runtime.options.send(message);
      }
    };
    runtime.watcher =
      options.mirror?.reportingTo(report) ??
      (await watchFolder(options.folder, report));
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
      status: this.status(),
    });
  }

  status(): RuntimeStatus {
    return {
      name: this.settings.name,
      local: this.options.mirror === undefined,
      folder: this.options.folder,
      permissionDefault: this.settings.permissionDefault,
      maxTurns: this.settings.maxTurns,
      agents: this.agents.map((agent) => agent.status),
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
        this.watcher?.serverWrote(message);
        return;
      case "agent.signIn":
      case "agent.signInSecret":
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
    return callConotesTool(turn, this.options.folder, name, input);
  }

  async settled(): Promise<void> {
    await this.watcher?.settled();
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const turn of this.turns.values()) turn.cancel();
    this.watcher?.close();
    await this.tools?.close();
    const hosts = await Promise.allSettled(this.hosts.values());
    for (const host of hosts) {
      if (host.status === "fulfilled") host.value.close();
    }
    this.hosts.clear();
  }

  private chat(chatId: string): ChatSession {
    const existing = this.chats.get(chatId);
    if (existing !== undefined) return existing;
    const created: ChatSession = { agent: "", sessionId: null, notes: [] };
    this.chats.set(chatId, created);
    return created;
  }

  private attributed(report: FileReport): FileReport[] {
    if (report.type !== "file.changed" || report.by !== undefined) {
      return [report];
    }
    const candidates = [...this.turns.values()].flatMap((turn) =>
      turn.unclaimedEdits(report).map(({ editId, diffs }) => ({
        turn,
        by: { chatId: turn.chatId, turnId: turn.turnId, editId },
        diffs,
      })),
    );
    const writes = attributeWrite(report, candidates);
    for (const { turn, by } of candidates) {
      if (writes.some((write) => write.by === by)) turn.claim(by.editId);
    }
    return writes;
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
    if (this.closed) return;
    this.options.send({ v: 1, type: "runtime.status", status: this.status() });
  }

  private setProblem(agent: string, problem: AgentProblem | null): void {
    if (problem === null) this.problems.delete(agent);
    else this.problems.set(agent, problem);
    void this.announce();
  }

  private async configure(change: RuntimeChange): Promise<void> {
    const settings = this.settings;
    switch (change.kind) {
      case "agent.enable":
        this.settings = {
          ...settings,
          disabled: change.enabled
            ? settings.disabled.filter((id) => id !== change.agent)
            : [...new Set([...settings.disabled, change.agent])],
        };
        break;
      case "agent.add":
        this.settings = {
          ...settings,
          custom: [
            ...settings.custom.filter((agent) => agent.id !== change.agent),
            { id: change.agent, name: change.name, command: change.command },
          ],
        };
        break;
      case "agent.remove":
        this.settings = {
          ...settings,
          custom: settings.custom.filter((agent) => agent.id !== change.agent),
        };
        await this.stopHost(change.agent);
        break;
      case "permissions":
        this.settings = {
          ...settings,
          permissionDefault: change.permissionDefault,
        };
        break;
      case "agent.install":
        await this.install(change.agent);
        return;
    }
    await saveSettings(this.options.home, this.settings);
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

  private async stopHost(agent: string): Promise<void> {
    const host = this.hosts.get(agent);
    this.hosts.delete(agent);
    this.tools?.forget({ agent });
    (await host?.catch(() => null))?.close();
  }

  private host(agent: string): Promise<AgentHost> {
    const existing = this.hosts.get(agent);
    if (existing !== undefined) return existing;
    const command = this.agents.find(
      (item) => item.status.id === agent,
    )?.command;
    if (command === undefined || command === null) {
      return Promise.reject(
        new Error(`${agent} is not available on this computer`),
      );
    }
    const starting = AgentHost.start(command);
    this.hosts.set(agent, starting);
    starting.then(
      (host) => {
        void host.stopped.then(() => {
          if (this.hosts.get(agent) !== starting) return;
          this.hosts.delete(agent);
          this.tools?.forget({ agent });
        });
      },
      () => {
        if (this.hosts.get(agent) === starting) this.hosts.delete(agent);
      },
    );
    return starting;
  }

  private toolsFor(
    host: AgentHost,
    session: { chatId: string; agent: string },
  ): McpServer[] {
    if (this.tools === null) return [];
    const server = this.tools.serverFor(session, !host.streamsToolInput);
    if (host.speaksMcpOverHttp) return [server];
    return [bridgeServer(this.options.toolBridge, server.url)];
  }

  private async openSession(
    host: AgentHost,
    message: TurnStart,
    turn: TurnRun,
  ): Promise<OpenedSession & { resumed: boolean }> {
    const chat = this.chat(message.chatId);
    const resume = message.resume?.sessionId ?? null;
    if (resume !== null) {
      if (host.hasSession(resume)) {
        host.attach(resume, turn.handler());
        return { sessionId: resume, configOptions: [], resumed: true };
      }
      if (host.canLoad) {
        try {
          const loaded = await host.loadSession(
            resume,
            this.options.folder,
            turn.handler(),
            this.toolsFor(host, {
              chatId: message.chatId,
              agent: message.agent.agent,
            }),
          );
          return { ...loaded, resumed: true };
        } catch {
          chat.sessionId = null;
        }
      }
    }
    const opened = await host.newSession(
      this.options.folder,
      turn.handler(),
      this.toolsFor(host, {
        chatId: message.chatId,
        agent: message.agent.agent,
      }),
    );
    return { ...opened, resumed: false };
  }

  private async configureSession(
    host: AgentHost,
    session: OpenedSession,
    agent: AgentChoice,
  ): Promise<void> {
    if (session.configOptions.length === 0) return;
    this.learned.set(agent.agent, optionsOf(session.configOptions));
    void this.announce();
    const choose = async (category: string, value: string | undefined) => {
      const option = session.configOptions.find(
        (item) => item.category === category,
      );
      if (value === undefined || option === undefined) return;
      if (option.currentValue === value) return;
      await host.configure(session.sessionId, option.id, value);
    };
    await choose("model", agent.model);
    await choose("thought_level", agent.effort);
  }

  private async runTurn(message: TurnStart): Promise<void> {
    const chat = this.chat(message.chatId);
    const turn = new TurnRun(message.chatId, message.turnId, {
      folder: this.options.folder,
      send: this.options.send,
      permissionDefault: () => this.settings.permissionDefault,
      runtimeWrote: (path, content) =>
        this.watcher?.runtimeWrote(path, content) ?? { version: null },
      writing: (write) =>
        this.watcher === null ? write() : this.watcher.writing(write),
      notes: chat.notes,
    });
    this.turns.set(message.turnId, turn);
    try {
      await this.watcher?.ready();
      const host = await this.host(message.agent.agent);
      const session = await this.openSession(host, message, turn);
      chat.agent = message.agent.agent;
      chat.sessionId = session.sessionId;
      const problem = this.problems.get(message.agent.agent);
      if (problem !== undefined && problem.state !== "installing") {
        this.setProblem(message.agent.agent, null);
      }
      await this.configureSession(host, session, message.agent);
      this.options.send({
        ...turn.address(),
        type: "session.ready",
        sessionId: session.sessionId,
        resumed: session.resumed,
      });
      const stopReason = turn.cancelled
        ? "cancelled"
        : await host.prompt(
            session.sessionId,
            (session.resumed ? "" : systemPrompt(!host.streamsToolInput)) +
              turn.takeNotes() +
              promptText(message.input),
          );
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
      if (isAuthRequired(error)) {
        this.setProblem(message.agent.agent, {
          state: "needs-sign-in",
          message: `Sign in to ${message.agent.agent} on this computer, then try again`,
        });
      }
      this.options.send({
        ...turn.address(),
        type: "turn.ended",
        result: { kind: "failed", error: errorText(error).slice(0, 5000) },
      });
    } finally {
      this.turns.delete(message.turnId);
    }
  }

  private cancel(chatId: string, turnId: string): void {
    const turn = this.turns.get(turnId);
    if (turn === undefined) return;
    turn.cancel();
    const sessionId = this.chats.get(chatId)?.sessionId ?? null;
    const host = this.hosts.get(this.chats.get(chatId)?.agent ?? "");
    if (sessionId === null || host === undefined) return;
    void host.then((ready) => ready.cancel(sessionId)).catch(() => undefined);
  }
}
