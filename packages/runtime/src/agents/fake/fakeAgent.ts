import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import {
  agent,
  methods,
  PROTOCOL_VERSION,
  RequestError,
  type AgentApp,
  type AgentContext,
  type ClientCapabilities,
  type McpServer,
  type StopReason,
} from "@agentclientprotocol/sdk";
import { choiceOptions, choicesText, type FakeChoices } from "./fakeChoices";
import { fakeAuth, type FakeSignIn } from "./fakeSignIn";
import { callMcpTool, type ToolResult } from "./mcpCall";
import {
  fakeCommands,
  inThreadOf,
  permissionCall,
  sessionUpdateFor,
} from "./fakeUpdates";
import {
  sessionRecordSchema,
  type Scenario,
  type ScenarioStep,
  type SessionRecord,
  type UpdateStep,
} from "./scenario";

interface Session extends SessionRecord {
  turn: AbortController | undefined;
  mcpServers: McpServer[];
  updateDelayMs: number;
  rawStream: boolean;
  mode?: string;
  picked?: Record<string, unknown>;
}

interface FakeAgentOptions {
  scenarioFor: (prompt: string) => Scenario;
  stateDir: string | undefined;
  directWrites?: boolean;
  mcpOverHttp?: boolean;
  claudeCode?: boolean;
  extraFolders?: boolean;
  reportsSignIn?: boolean;
  signIn?: FakeSignIn;
  modes?: { current: string; available: string[] };
  choices?: FakeChoices;
}

const allowOptionId = "allow";
const rawMessageMethod = "_claude/sdkMessage";
const rawStreamRequest = z.object({
  claudeCode: z.object({
    emitRawSDKMessages: z.union([
      z.literal(true),
      z.array(z.object({ type: z.string() })),
    ]),
  }),
});

function asksForStream(meta: unknown): boolean {
  const wanted = rawStreamRequest.safeParse(meta).data?.claudeCode;
  if (wanted === undefined) return false;
  return (
    wanted.emitRawSDKMessages === true ||
    wanted.emitRawSDKMessages.some((filter) => filter.type === "stream_event")
  );
}
function directoriesOf(directories: string[] | null | undefined): {
  additionalDirectories?: string[];
} {
  return directories == null || directories.length === 0
    ? {}
    : { additionalDirectories: directories };
}

const sessionIdPattern = /^[0-9a-f-]{36}$/;

async function callTool(
  session: Session,
  step: Extract<ScenarioStep, { type: "callTool" }>,
): Promise<ToolResult> {
  const server = session.mcpServers.find((item) => item.name === step.server);
  if (server === undefined) {
    return { isError: true, text: `No MCP server named ${step.server}` };
  }
  try {
    return await callMcpTool(server, step.tool, step.input);
  } catch (error) {
    return {
      isError: true,
      text: error instanceof Error ? error.message : "The tool call failed",
    };
  }
}

export function fakeAgent({
  scenarioFor,
  stateDir,
  directWrites = false,
  mcpOverHttp = true,
  claudeCode = false,
  extraFolders = true,
  reportsSignIn = false,
  signIn,
  modes,
  choices,
}: FakeAgentOptions): AgentApp {
  const modeState = (session: Session) =>
    modes === undefined
      ? {}
      : {
          modes: {
            currentModeId: session.mode ?? modes.current,
            availableModes: modes.available.map((id) => ({ id, name: id })),
          },
        };
  const sessions = new Map<string, Session>();
  const auth = fakeAuth(signIn);
  let clientCapabilities: ClientCapabilities = {};
  let delivered = Promise.resolve();

  const recordPath = (sessionId: string): string | undefined =>
    stateDir === undefined || !sessionIdPattern.test(sessionId)
      ? undefined
      : join(stateDir, `${sessionId}.json`);

  const save = async (sessionId: string, session: Session): Promise<void> => {
    const path = recordPath(sessionId);
    if (path === undefined || stateDir === undefined) return;
    const record: SessionRecord = {
      cwd: session.cwd,
      ...(session.additionalDirectories === undefined
        ? {}
        : { additionalDirectories: session.additionalDirectories }),
      history: session.history,
      mcpServers: session.mcpServers,
      meta: session.meta,
    };
    await mkdir(stateDir, { recursive: true });
    await writeFile(path, JSON.stringify(record));
  };

  const restore = async (sessionId: string): Promise<Session | undefined> => {
    const path = recordPath(sessionId);
    if (path === undefined) return undefined;
    const text = await readFile(path, "utf8").catch(() => undefined);
    if (text === undefined) return undefined;
    const record = sessionRecordSchema.parse(JSON.parse(text));
    return {
      ...record,
      turn: undefined,
      mcpServers: [],
      updateDelayMs: 0,
      rawStream: false,
    };
  };

  const deliver = async (
    session: Session,
    notify: () => Promise<void>,
  ): Promise<void> => {
    const due = Date.now() + session.updateDelayMs;
    const sent = delivered.then(async () => {
      if (due > Date.now()) await sleep(due - Date.now());
      await notify();
    });
    delivered = sent.catch(() => undefined);
    if (session.updateDelayMs === 0) await sent;
  };

  const send = (
    client: AgentContext,
    sessionId: string,
    session: Session,
    step: UpdateStep,
  ): Promise<void> => {
    const update = sessionUpdateFor(step, session.cwd);
    return deliver(session, () =>
      client.notify(methods.client.session.update, { sessionId, update }),
    );
  };

  const readText = async (
    client: AgentContext,
    sessionId: string,
    path: string,
  ): Promise<string> => {
    if (directWrites || clientCapabilities.fs?.readTextFile !== true) {
      return readFile(path, "utf8");
    }
    const response = await client.request(methods.client.fs.readTextFile, {
      sessionId,
      path,
    });
    return response.content;
  };

  const writeText = async (
    client: AgentContext,
    sessionId: string,
    path: string,
    content: string,
  ): Promise<void> => {
    if (directWrites || clientCapabilities.fs?.writeTextFile !== true) {
      await writeFile(path, content);
      return;
    }
    await client.request(methods.client.fs.writeTextFile, {
      sessionId,
      path,
      content,
    });
  };

  const runStep = async (
    client: AgentContext,
    sessionId: string,
    session: Session,
    step: ScenarioStep,
    signal: AbortSignal,
  ): Promise<StopReason | undefined> => {
    switch (step.type) {
      case "userText":
      case "text":
      case "thought":
      case "toolCall":
      case "toolCallUpdate":
        session.history.push(step);
        await send(client, sessionId, session, step);
        return undefined;
      case "permission": {
        const { outcome } = await client.request(
          methods.client.session.requestPermission,
          {
            sessionId,
            toolCall: permissionCall(step, session.cwd),
            options: [
              { optionId: allowOptionId, name: "Allow", kind: "allow_once" },
              { optionId: "reject", name: "Reject", kind: "reject_once" },
            ],
          },
        );
        if (outcome.outcome === "cancelled") return "cancelled";
        if (outcome.optionId === allowOptionId) return undefined;
        const failed: UpdateStep = {
          type: "toolCallUpdate",
          toolCallId: step.toolCallId,
          status: "failed",
        };
        session.history.push(failed);
        await send(client, sessionId, session, failed);
        return "end_turn";
      }
      case "writeFile":
        await writeText(
          client,
          sessionId,
          resolve(session.cwd, step.path),
          step.content,
        );
        return undefined;
      case "sayMode":
      case "sayChoices": {
        const mode = `Mode: ${session.mode ?? modes?.current ?? "none"}`;
        const text =
          step.type === "sayMode" ? mode : choicesText(choices, session.picked);
        const said: UpdateStep = { type: "text", text };
        session.history.push(said);
        await send(client, sessionId, session, said);
        return undefined;
      }
      case "sayWhere": {
        const extra = session.additionalDirectories ?? [];
        const said: UpdateStep = {
          type: "text",
          text: `Working in ${session.cwd}${extra.length === 0 ? "" : ` with ${extra.join(", ")}`}`,
        };
        session.history.push(said);
        await send(client, sessionId, session, said);
        return undefined;
      }
      case "readFile": {
        const text = await readText(
          client,
          sessionId,
          resolve(session.cwd, step.path),
        ).then(
          (content) => `Read ${step.path}: ${content}`,
          () => `Could not read ${step.path}`,
        );
        const said: UpdateStep = { type: "text", text };
        session.history.push(said);
        await send(client, sessionId, session, said);
        return undefined;
      }
      case "editFile": {
        const path = resolve(session.cwd, step.path);
        const text = await readText(client, sessionId, path);
        const matches = text.split(step.oldText).length - 1;
        if (matches !== 1) {
          throw RequestError.internalError(
            { path: step.path, matches },
            "oldText must match exactly once",
          );
        }
        await writeText(
          client,
          sessionId,
          path,
          text.replace(step.oldText, () => step.newText),
        );
        return undefined;
      }
      case "pause":
        await sleep(step.ms, undefined, { signal }).catch(() => undefined);
        return undefined;
      case "callTool": {
        const called: UpdateStep = {
          type: "toolCall",
          toolCallId: step.toolCallId,
          title: `${step.server}: ${step.tool}`,
          kind: "other",
          name: `mcp__${step.server}__${step.tool}`,
          rawInput: step.input,
        };
        session.history.push(called);
        await send(client, sessionId, session, called);
        const result = await callTool(session, step);
        const answered: UpdateStep = {
          type: "toolCallUpdate",
          toolCallId: step.toolCallId,
          status: result.isError ? "failed" : "completed",
          content: [
            { type: "content", content: { type: "text", text: result.text } },
          ],
        };
        session.history.push(answered);
        await send(client, sessionId, session, answered);
        return undefined;
      }
      case "fail":
        throw RequestError.internalError(undefined, step.message);
      case "rawEvent":
        if (!session.rawStream) return undefined;
        await deliver(session, () =>
          client.notify(rawMessageMethod, {
            sessionId,
            message: {
              type: "stream_event",
              event: step.event,
              parent_tool_use_id: null,
              uuid: randomUUID(),
              session_id: sessionId,
            },
          }),
        );
        return undefined;
    }
  };

  return agent({ name: "conotes-fake-agent" })
    .onRequest(methods.agent.initialize, ({ params }) => {
      clientCapabilities = params.clientCapabilities ?? {};
      return {
        protocolVersion: PROTOCOL_VERSION,
        agentCapabilities: {
          loadSession: true,
          sessionCapabilities: {
            close: {},
            ...(extraFolders ? { additionalDirectories: {} } : {}),
          },
          mcpCapabilities: { http: mcpOverHttp, sse: false },
          ...(reportsSignIn ? { auth: { status: {} } } : {}),
          ...(claudeCode
            ? { _meta: { claudeCode: { promptQueueing: true } } }
            : {}),
        },
        authMethods: auth.authMethods,
        agentInfo: { name: "conotes-fake-agent", version: "0.0.0" },
      };
    })
    .onRequest(methods.agent.auth.status, () => ({
      state: auth.state(sessions.size),
    }))
    .onRequest(
      methods.agent.authenticate,
      async ({ params, client, requestId }) => {
        await auth.authenticate(client, requestId, params.methodId);
        return {};
      },
    )
    .onRequest(methods.agent.session.new, async ({ params, client }) => {
      auth.required();
      const sessionId = randomUUID();
      const session: Session = {
        cwd: params.cwd,
        ...directoriesOf(params.additionalDirectories),
        history: [],
        turn: undefined,
        mcpServers: params.mcpServers,
        meta: params._meta,
        updateDelayMs: 0,
        rawStream: asksForStream(params._meta),
      };
      sessions.set(sessionId, session);
      await save(sessionId, session);
      setTimeout(() => {
        void client
          .notify(methods.client.session.update, {
            sessionId,
            update: {
              sessionUpdate: "available_commands_update",
              availableCommands: fakeCommands,
            },
          })
          .catch(() => undefined);
      }, 0);
      return { sessionId, ...modeState(session), ...choiceOptions(choices) };
    })
    .onRequest(methods.agent.session.load, async ({ params, client }) => {
      auth.required();
      const session =
        sessions.get(params.sessionId) ?? (await restore(params.sessionId));
      if (session === undefined) {
        throw RequestError.sessionNotFound(params.sessionId);
      }
      session.cwd = params.cwd;
      delete session.additionalDirectories;
      Object.assign(session, directoriesOf(params.additionalDirectories));
      session.mcpServers = params.mcpServers;
      session.meta = params._meta;
      session.rawStream = asksForStream(params._meta);
      sessions.set(params.sessionId, session);
      for (const step of session.history) {
        await send(client, params.sessionId, session, step);
      }
      await delivered;
      return modeState(session);
    })
    .onRequest(methods.agent.session.setMode, ({ params }) => {
      const session = sessions.get(params.sessionId);
      if (session === undefined) {
        throw RequestError.sessionNotFound(params.sessionId);
      }
      session.mode = params.modeId;
      return {};
    })
    .onRequest(methods.agent.session.close, ({ params }) => {
      sessions.delete(params.sessionId);
      return {};
    })
    .onRequest(methods.agent.session.setConfigOption, ({ params }) => {
      const session: Partial<Session> = sessions.get(params.sessionId) ?? {};
      session.picked = { ...session.picked, [params.configId]: params.value };
      return choiceOptions(choices, session.picked);
    })
    .onRequest(methods.agent.session.prompt, async ({ params, client }) => {
      const session = sessions.get(params.sessionId);
      if (session === undefined) {
        throw RequestError.sessionNotFound(params.sessionId);
      }
      if (session.turn !== undefined) {
        throw RequestError.invalidRequest(undefined, "A turn is running");
      }
      const turn = new AbortController();
      session.turn = turn;
      const text = params.prompt
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("");
      session.history.push({ type: "userText", text });
      const scenario = scenarioFor(text);
      session.updateDelayMs = scenario.updateDelayMs ?? 0;
      try {
        for (const step of scenario.steps) {
          if (turn.signal.aborted) return { stopReason: "cancelled" };
          const stopReason = await runStep(
            client,
            params.sessionId,
            session,
            inThreadOf(text, step),
            turn.signal,
          );
          if (stopReason !== undefined) return { stopReason };
        }
        return { stopReason: turn.signal.aborted ? "cancelled" : "end_turn" };
      } finally {
        await delivered;
        session.turn = undefined;
        await save(params.sessionId, session);
      }
    })
    .onNotification(methods.agent.session.cancel, ({ params }) => {
      sessions.get(params.sessionId)?.turn?.abort();
    });
}
