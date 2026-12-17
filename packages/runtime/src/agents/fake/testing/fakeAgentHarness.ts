import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Writable } from "node:stream";
import {
  client,
  methods,
  ndJsonStream,
  PROTOCOL_VERSION,
  type ClientContext,
  type McpServer,
  type RequestPermissionRequest,
  type RequestPermissionResponse,
} from "@agentclientprotocol/sdk";
import { z } from "zod";
import { fakeAgentCommand } from "../fakeAgentCommand";
import type { Scenario } from "../scenario";
import { fakeWorkspaceFiles } from "../scenarios";

export interface Message {
  method: string;
  params: unknown;
}

export interface AgentOptions {
  fs?: boolean;
  stateDir?: string;
  answer?: (
    request: RequestPermissionRequest,
    agent: ClientContext,
  ) => Promise<RequestPermissionResponse>;
}

export interface Workspace {
  cwd: string;
  roadmap: string;
}

export const originalRoadmap = fakeWorkspaceFiles["Roadmap.md"];
export const editedRoadmap = originalRoadmap.replace(
  "Ship the editor.",
  "Ship the editor and the chat.",
);

export async function workspace(): Promise<Workspace> {
  const cwd = await mkdtemp(join(tmpdir(), "conotes-fake-agent-"));
  const roadmap = join(cwd, "Roadmap.md");
  await writeFile(roadmap, originalRoadmap);
  return { cwd, roadmap };
}

export async function withAgent<T>(
  scenario: Scenario,
  options: AgentOptions,
  op: (agent: ClientContext, messages: Message[]) => Promise<T>,
): Promise<{ result: T; messages: Message[]; files: Map<string, string> }> {
  const { command, args, env } = fakeAgentCommand(
    { scenario },
    options.stateDir,
  );
  const child = spawn(command, args, {
    env: { ...process.env, ...env },
    stdio: ["pipe", "pipe", "inherit"],
  });
  const exited = once(child, "exit");
  const messages: Message[] = [];
  const files = new Map<string, string>();
  const app = client({ name: "fake-agent-test" })
    .onNotification(methods.client.session.update, ({ params }) => {
      if (params.update.sessionUpdate === "available_commands_update") return;
      messages.push({ method: methods.client.session.update, params });
    })
    .onRequest(
      methods.client.session.requestPermission,
      async ({ params, agent }) => {
        messages.push({
          method: methods.client.session.requestPermission,
          params,
        });
        assert.ok(options.answer, "unexpected permission request");
        return options.answer(params, agent);
      },
    )
    .onRequest(methods.client.fs.readTextFile, async ({ params }) => {
      messages.push({ method: methods.client.fs.readTextFile, params });
      return {
        content:
          files.get(params.path) ?? (await readFile(params.path, "utf8")),
      };
    })
    .onRequest(methods.client.fs.writeTextFile, ({ params }) => {
      messages.push({ method: methods.client.fs.writeTextFile, params });
      files.set(params.path, params.content);
      return {};
    });
  const result = await app.connectWith(
    ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)),
    async (agent) => {
      const fs = options.fs === true;
      const initialized = await agent.request(methods.agent.initialize, {
        protocolVersion: PROTOCOL_VERSION,
        clientCapabilities: { fs: { readTextFile: fs, writeTextFile: fs } },
      });
      assert.equal(initialized.agentCapabilities?.loadSession, true);
      return op(agent, messages);
    },
  );
  child.stdin.end();
  await exited;
  return { result, messages, files };
}

export async function promptOnce(
  agent: ClientContext,
  cwd: string,
  text = "Go",
  mcpServers: McpServer[] = [],
): Promise<{ sessionId: string; stopReason: string }> {
  const { sessionId } = await agent.request(methods.agent.session.new, {
    cwd,
    mcpServers,
  });
  const { stopReason } = await agent.request(methods.agent.session.prompt, {
    sessionId,
    prompt: [{ type: "text", text }],
  });
  return { sessionId, stopReason };
}

export function updates(sessionId: string, list: unknown[]): Message[] {
  return list.map((update) => ({
    method: "session/update",
    params: { sessionId, update },
  }));
}

export function text(value: string): unknown {
  return {
    sessionUpdate: "agent_message_chunk",
    content: { type: "text", text: value },
  };
}

const notificationSchema = z.looseObject({ update: z.looseObject({}) });

export function updateOf(message: Message): Record<string, unknown> {
  return notificationSchema.parse(message.params).update;
}
