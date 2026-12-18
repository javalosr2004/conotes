import { spawn } from "node:child_process";
import { once } from "node:events";
import { Readable, Writable } from "node:stream";
import {
  client,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  RequestError,
  type AuthMethod,
  type ClientConnection,
  type CreateElicitationRequest,
  type CreateElicitationResponse,
  type McpServer,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionConfigOption,
  type SessionModeState,
  type SessionUpdate,
  type StopReason,
} from "@agentclientprotocol/sdk";
import type { AgentSlashCommand } from "@conotes/protocol";
import { z } from "zod";
import { errorText } from "../sentErrors";
import { rawMessageMethod, streamToolInput } from "../turns/toolDrafts";
import type { AgentCommand, SessionMeta } from "./catalog";

export interface SessionHandler {
  update: (update: SessionUpdate) => void;
  permission: (
    request: RequestPermissionRequest,
  ) => Promise<RequestPermissionResponse>;
  readFile: (path: string) => Promise<string>;
  writeFile: (path: string, content: string) => Promise<void>;
  toolInput: (message: unknown) => void;
}

export interface SessionFolders {
  cwd: string;
  extraFolders: readonly string[];
}

export interface SignInMethod {
  id: string;
  name: string;
  description?: string;
}

export interface SignInHandler {
  elicit: (
    request: CreateElicitationRequest,
  ) => Promise<CreateElicitationResponse>;
  completed: () => void;
}

export interface OpenedSession {
  sessionId: string;
  configOptions: SessionConfigOption[];
  modes: SessionModeState | null;
}

const authRequiredCode = -32000;
const terminalMethodSchema = z.object({ type: z.literal("terminal") });
const rawMessageSchema = z.object({
  sessionId: z.string(),
  message: z.unknown(),
});

export function isAuthRequired(error: unknown): boolean {
  return error instanceof RequestError && error.code === authRequiredCode;
}

function signInMethodsOf(methods: readonly AuthMethod[]): SignInMethod[] {
  return methods.flatMap((method) => {
    if (terminalMethodSchema.safeParse(method).success) return [];
    const id = method.id.slice(0, 200);
    if (id === "") return [];
    const description = method.description?.trim().slice(0, 1000);
    return [
      {
        id,
        name: method.name.trim().slice(0, 200) || id,
        ...(description ? { description } : {}),
      },
    ];
  });
}

function slashCommandsOf(
  commands: readonly {
    name: string;
    description: string;
    input?: { hint: string } | null;
  }[],
): AgentSlashCommand[] {
  return commands.slice(0, 200).flatMap((command) => {
    const name = command.name.trim().replace(/^\//, "").slice(0, 100);
    if (name === "") return [];
    const hint = command.input?.hint.trim().slice(0, 200);
    return [
      {
        name,
        description: command.description.slice(0, 500),
        ...(hint ? { hint } : {}),
      },
    ];
  });
}

function processEnv(extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value !== undefined && name !== "CLAUDECODE") env[name] = value;
  }
  return { ...env, ...extra };
}

export class AgentHost {
  private readonly handlers = new Map<string, SessionHandler>();
  private connection: ClientConnection | null = null;
  private signingIn: SignInHandler | null = null;
  signInMethods: SignInMethod[] = [];
  canLoad = false;
  speaksMcpOverHttp = false;
  streamsToolInput = false;
  extraFolders = false;
  canClose = false;
  reportsSignIn = false;
  readonly stopped: Promise<string>;

  private constructor(
    private readonly child: ReturnType<typeof spawn>,
    stopped: Promise<string>,
    private readonly signInChanged: (state: string) => void,
    private readonly commandsChanged: (commands: AgentSlashCommand[]) => void,
  ) {
    this.stopped = stopped;
  }

  static async start(
    command: AgentCommand,
    signInChanged: (state: string) => void = () => undefined,
    commandsChanged: (commands: AgentSlashCommand[]) => void = () => undefined,
  ): Promise<AgentHost> {
    const child = spawn(command.command, command.args, {
      env: processEnv(command.env),
      stdio: ["pipe", "pipe", "inherit"],
    });
    const stopped = Promise.race([
      once(child, "exit").then(
        ([code]) => `The agent exited with code ${String(code)}`,
      ),
      once(child, "error").then(([error]) => errorText(error)),
    ]);
    const host = new AgentHost(child, stopped, signInChanged, commandsChanged);
    const { stdin, stdout } = child;
    host.connection = host
      .app()
      .connect(ndJsonStream(Writable.toWeb(stdin), Readable.toWeb(stdout)));
    const initialized = await Promise.race([
      host.agent().request(methods.agent.initialize, {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: {
          fs: { readTextFile: true, writeTextFile: true },
          elicitation: { form: {}, url: {} },
        },
      }),
      stopped.then((reason) => Promise.reject(new Error(reason))),
    ]);
    host.canLoad = initialized.agentCapabilities?.loadSession === true;
    host.signInMethods = signInMethodsOf(initialized.authMethods ?? []);
    host.speaksMcpOverHttp =
      initialized.agentCapabilities?.mcpCapabilities?.http === true;
    host.canClose =
      initialized.agentCapabilities?.sessionCapabilities?.close != null;
    host.extraFolders =
      initialized.agentCapabilities?.sessionCapabilities
        ?.additionalDirectories != null;
    host.streamsToolInput =
      typeof initialized.agentCapabilities?._meta?.claudeCode === "object";
    host.reportsSignIn = initialized.agentCapabilities?.auth?.status != null;
    return host;
  }

  async signInState(): Promise<string | null> {
    if (!this.reportsSignIn) return null;
    const { state } = await this.agent().request(methods.agent.auth.status, {});
    return state;
  }

  async newSession(
    where: SessionFolders,
    handler: SessionHandler,
    mcpServers: McpServer[],
    meta: SessionMeta,
  ): Promise<OpenedSession> {
    const opened = await this.agent().request(methods.agent.session.new, {
      ...this.folders(where),
      mcpServers,
      ...this.meta(meta),
    });
    this.handlers.set(opened.sessionId, handler);
    return {
      sessionId: opened.sessionId,
      configOptions: opened.configOptions ?? [],
      modes: opened.modes ?? null,
    };
  }

  async sessionOptions(cwd: string): Promise<SessionConfigOption[]> {
    const opened = await this.agent().request(methods.agent.session.new, {
      cwd,
      mcpServers: [],
    });
    await this.agent()
      .request(methods.agent.session.close, { sessionId: opened.sessionId })
      .catch(() => undefined);
    return opened.configOptions ?? [];
  }

  async loadSession(
    sessionId: string,
    where: SessionFolders,
    handler: SessionHandler,
    mcpServers: McpServer[],
    meta: SessionMeta,
  ): Promise<OpenedSession> {
    this.handlers.delete(sessionId);
    const loaded = await this.agent().request(methods.agent.session.load, {
      sessionId,
      ...this.folders(where),
      mcpServers,
      ...this.meta(meta),
    });
    this.handlers.set(sessionId, handler);
    return {
      sessionId,
      configOptions: loaded.configOptions ?? [],
      modes: loaded.modes ?? null,
    };
  }

  hasSession(sessionId: string): boolean {
    return this.handlers.has(sessionId);
  }

  attach(sessionId: string, handler: SessionHandler): void {
    this.handlers.set(sessionId, handler);
  }

  async configure(
    sessionId: string,
    configId: string,
    value: string,
  ): Promise<void> {
    await this.agent().request(methods.agent.session.setConfigOption, {
      sessionId,
      configId,
      value,
    });
  }

  async setMode(sessionId: string, modeId: string): Promise<void> {
    await this.agent().request(methods.agent.session.setMode, {
      sessionId,
      modeId,
    });
  }

  async prompt(sessionId: string, text: string): Promise<StopReason> {
    const response = await Promise.race([
      this.agent().request(methods.agent.session.prompt, {
        sessionId,
        prompt: [{ type: "text", text }],
      }),
      this.stopped.then((reason) => Promise.reject(new Error(reason))),
    ]);
    return response.stopReason;
  }

  async authenticate(
    methodId: string,
    handler: SignInHandler,
    signal: AbortSignal,
  ): Promise<void> {
    this.signingIn = handler;
    try {
      await Promise.race([
        this.agent().request(
          methods.agent.authenticate,
          { methodId },
          { cancellationSignal: signal, stopWaitingOnCancel: true },
        ),
        this.stopped.then((reason) => Promise.reject(new Error(reason))),
      ]);
    } finally {
      if (this.signingIn === handler) this.signingIn = null;
    }
  }

  async cancel(sessionId: string): Promise<void> {
    await this.agent().notify(methods.agent.session.cancel, { sessionId });
  }

  close(): void {
    this.connection?.close();
    this.child.kill();
  }

  private folders(where: SessionFolders): {
    cwd: string;
    additionalDirectories?: string[];
  } {
    return this.extraFolders && where.extraFolders.length > 0
      ? { cwd: where.cwd, additionalDirectories: [...where.extraFolders] }
      : { cwd: where.cwd };
  }

  private meta(extra: SessionMeta): { _meta?: SessionMeta } {
    const base: SessionMeta = this.streamsToolInput ? streamToolInput : {};
    const keys = [...new Set([...Object.keys(base), ...Object.keys(extra)])];
    if (keys.length === 0) return {};
    return {
      _meta: Object.fromEntries(
        keys.map((key) => [key, { ...base[key], ...extra[key] }]),
      ),
    };
  }

  private agent(): ClientConnection["agent"] {
    if (this.connection === null) throw new Error("The agent is not connected");
    return this.connection.agent;
  }

  private handler(sessionId: string): SessionHandler {
    const handler = this.handlers.get(sessionId);
    if (handler === undefined) throw RequestError.sessionNotFound(sessionId);
    return handler;
  }

  private app(): ReturnType<typeof client> {
    return client({ name: "conotes" })
      .onNotification(methods.client.session.update, ({ params }) => {
        if (params.update.sessionUpdate === "available_commands_update") {
          this.commandsChanged(
            slashCommandsOf(params.update.availableCommands),
          );
        }
        this.handlers.get(params.sessionId)?.update(params.update);
      })
      .onNotification(
        rawMessageMethod,
        (params) => rawMessageSchema.parse(params),
        ({ params }) => {
          this.handlers.get(params.sessionId)?.toolInput(params.message);
        },
      )
      .onRequest(methods.client.elicitation.create, ({ params }) =>
        "requestId" in params && this.signingIn !== null
          ? this.signingIn.elicit(params)
          : { action: "decline" },
      )
      .onNotification(methods.client.auth.statusUpdate, ({ params }) => {
        this.signInChanged(params.state);
      })
      .onNotification(methods.client.elicitation.complete, () => {
        this.signingIn?.completed();
      })
      .onRequest(methods.client.session.requestPermission, ({ params }) =>
        this.handler(params.sessionId).permission(params),
      )
      .onRequest(methods.client.fs.readTextFile, async ({ params }) => {
        const content = await this.handler(params.sessionId).readFile(
          params.path,
        );
        if (params.line == null && params.limit == null) return { content };
        const start = Math.max(0, (params.line ?? 1) - 1);
        const lines = content.split("\n");
        const end = params.limit == null ? lines.length : start + params.limit;
        return { content: lines.slice(start, end).join("\n") };
      })
      .onRequest(methods.client.fs.writeTextFile, async ({ params }) => {
        await this.handler(params.sessionId).writeFile(
          params.path,
          params.content,
        );
        return {};
      });
  }
}
