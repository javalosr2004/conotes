import { spawn } from "node:child_process";
import { once } from "node:events";
import { Readable, Writable } from "node:stream";
import {
  client,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  RequestError,
  type ClientConnection,
  type McpServer,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
  type SessionConfigOption,
  type SessionUpdate,
  type StopReason,
} from "@agentclientprotocol/sdk";
import type { AgentCommand } from "./catalog";

export interface SessionHandler {
  update: (update: SessionUpdate) => void;
  permission: (
    request: RequestPermissionRequest,
  ) => Promise<RequestPermissionResponse>;
  readFile: (path: string) => Promise<string>;
  writeFile: (path: string, content: string) => Promise<void>;
}

export interface OpenedSession {
  sessionId: string;
  configOptions: SessionConfigOption[];
}

const authRequiredCode = -32000;

export function isAuthRequired(error: unknown): boolean {
  return error instanceof RequestError && error.code === authRequiredCode;
}

export function errorText(error: unknown): string {
  if (error instanceof Error && error.message !== "") return error.message;
  return "The agent stopped unexpectedly";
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
  canLoad = false;
  speaksMcpOverHttp = false;
  readonly stopped: Promise<string>;

  private constructor(
    private readonly child: ReturnType<typeof spawn>,
    stopped: Promise<string>,
  ) {
    this.stopped = stopped;
  }

  static async start(command: AgentCommand): Promise<AgentHost> {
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
    const host = new AgentHost(child, stopped);
    const { stdin, stdout } = child;
    host.connection = host
      .app()
      .connect(ndJsonStream(Writable.toWeb(stdin), Readable.toWeb(stdout)));
    const initialized = await Promise.race([
      host.agent().request(methods.agent.initialize, {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: { fs: { readTextFile: true, writeTextFile: true } },
      }),
      stopped.then((reason) => Promise.reject(new Error(reason))),
    ]);
    host.canLoad = initialized.agentCapabilities?.loadSession === true;
    host.speaksMcpOverHttp =
      initialized.agentCapabilities?.mcpCapabilities?.http === true;
    return host;
  }

  async newSession(
    cwd: string,
    handler: SessionHandler,
    mcpServers: McpServer[],
  ): Promise<OpenedSession> {
    const opened = await this.agent().request(methods.agent.session.new, {
      cwd,
      mcpServers,
    });
    this.handlers.set(opened.sessionId, handler);
    return {
      sessionId: opened.sessionId,
      configOptions: opened.configOptions ?? [],
    };
  }

  async loadSession(
    sessionId: string,
    cwd: string,
    handler: SessionHandler,
    mcpServers: McpServer[],
  ): Promise<OpenedSession> {
    this.handlers.delete(sessionId);
    const loaded = await this.agent().request(methods.agent.session.load, {
      sessionId,
      cwd,
      mcpServers,
    });
    this.handlers.set(sessionId, handler);
    return { sessionId, configOptions: loaded.configOptions ?? [] };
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

  async cancel(sessionId: string): Promise<void> {
    await this.agent().notify(methods.agent.session.cancel, { sessionId });
  }

  close(): void {
    this.connection?.close();
    this.child.kill();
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
        this.handlers.get(params.sessionId)?.update(params.update);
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
