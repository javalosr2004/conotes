import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  agent,
  methods,
  PROTOCOL_VERSION,
  RequestError,
  type AgentApp,
  type AgentContext,
  type ClientCapabilities,
  type McpServer,
  type SessionUpdate,
  type StopReason,
  type ToolCallContent,
} from "@agentclientprotocol/sdk";
import { callMcpTool, type ToolResult } from "./mcpCall";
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
}

interface FakeAgentOptions {
  scenarioFor: (prompt: string) => Scenario;
  stateDir: string | undefined;
  directWrites?: boolean;
  mcpOverHttp?: boolean;
}

type ToolStep = Extract<UpdateStep, { type: "toolCall" | "toolCallUpdate" }>;

const allowOptionId = "allow";
const sessionIdPattern = /^[0-9a-f-]{36}$/;

function toolCallFields(step: ToolStep, cwd: string) {
  const content = step.content?.map((item): ToolCallContent =>
    item.type === "diff" ? { ...item, path: resolve(cwd, item.path) } : item,
  );
  const locations = step.locations?.map((location) => ({
    path: resolve(cwd, location.path),
  }));
  return {
    ...(content === undefined ? {} : { content }),
    ...(locations === undefined ? {} : { locations }),
    ...("rawInput" in step ? { rawInput: step.rawInput } : {}),
  };
}

function sessionUpdateFor(step: UpdateStep, cwd: string): SessionUpdate {
  switch (step.type) {
    case "userText":
      return {
        sessionUpdate: "user_message_chunk",
        content: { type: "text", text: step.text },
      };
    case "text":
      return {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: step.text },
      };
    case "thought":
      return {
        sessionUpdate: "agent_thought_chunk",
        content: { type: "text", text: step.text },
      };
    case "toolCall":
      return {
        sessionUpdate: "tool_call",
        toolCallId: step.toolCallId,
        title: step.title,
        kind: step.kind,
        status: "pending",
        ...(step.name === undefined ? {} : { name: step.name }),
        ...toolCallFields(step, cwd),
      };
    case "toolCallUpdate":
      return {
        sessionUpdate: "tool_call_update",
        toolCallId: step.toolCallId,
        ...(step.status === undefined ? {} : { status: step.status }),
        ...(step.title === undefined ? {} : { title: step.title }),
        ...toolCallFields(step, cwd),
      };
  }
}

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
}: FakeAgentOptions): AgentApp {
  const sessions = new Map<string, Session>();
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
      history: session.history,
      mcpServers: session.mcpServers,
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
    return { ...record, turn: undefined, mcpServers: [], updateDelayMs: 0 };
  };

  const send = async (
    client: AgentContext,
    sessionId: string,
    session: Session,
    step: UpdateStep,
  ): Promise<void> => {
    const due = Date.now() + session.updateDelayMs;
    const update = sessionUpdateFor(step, session.cwd);
    const sent = delivered.then(async () => {
      if (due > Date.now()) await sleep(due - Date.now());
      await client.notify(methods.client.session.update, { sessionId, update });
    });
    delivered = sent.catch(() => undefined);
    if (session.updateDelayMs === 0) await sent;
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
            toolCall: { toolCallId: step.toolCallId, title: step.title },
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
    }
  };

  return agent({ name: "conotes-fake-agent" })
    .onRequest(methods.agent.initialize, ({ params }) => {
      clientCapabilities = params.clientCapabilities ?? {};
      return {
        protocolVersion: PROTOCOL_VERSION,
        agentCapabilities: {
          loadSession: true,
          mcpCapabilities: { http: mcpOverHttp, sse: false },
        },
        authMethods: [],
        agentInfo: { name: "conotes-fake-agent", version: "0.0.0" },
      };
    })
    .onRequest(methods.agent.session.new, async ({ params }) => {
      const sessionId = randomUUID();
      const session: Session = {
        cwd: params.cwd,
        history: [],
        turn: undefined,
        mcpServers: params.mcpServers,
        updateDelayMs: 0,
      };
      sessions.set(sessionId, session);
      await save(sessionId, session);
      return { sessionId };
    })
    .onRequest(methods.agent.session.load, async ({ params, client }) => {
      const session =
        sessions.get(params.sessionId) ?? (await restore(params.sessionId));
      if (session === undefined) {
        throw RequestError.sessionNotFound(params.sessionId);
      }
      session.cwd = params.cwd;
      session.mcpServers = params.mcpServers;
      sessions.set(params.sessionId, session);
      for (const step of session.history) {
        await send(client, params.sessionId, session, step);
      }
      await delivered;
      return {};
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
            step,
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
