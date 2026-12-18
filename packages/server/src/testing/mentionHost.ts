import { randomUUID } from "node:crypto";
import { mentionHref, newMentionId, schema } from "@conotes/core";
import type { MentionTarget } from "@conotes/core";
import type { ServerToRuntimeMessage } from "@conotes/protocol";
import { WorkspaceHost } from "../workspace/workspaceHost";
import type { HostOptions } from "../workspace/workspaceHost";
import { FakeRuntime, fakeRuntimeStatus } from "./fakeRuntime";
import { TestClient, pageIdAt } from "./testClient";
import { makeWorkspace } from "./workspaceFolder";

export type TurnStart = Extract<ServerToRuntimeMessage, { type: "turn.start" }>;

const never = { saveDelayMs: 600_000, snapshotDelayMs: 600_000 };
const agents = [
  "fake",
  "other",
  "third",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
];

export function agent(id: string): MentionTarget {
  return { kind: "agent", id };
}

export async function attachRuntime(
  host: WorkspaceHost,
  userId: string,
  agentHandoffs = 10,
): Promise<FakeRuntime> {
  const base = fakeRuntimeStatus.agents[0];
  if (base === undefined) throw new Error("No fake agent");
  const name = userId === "ana" ? "Ana" : "Bo";
  return FakeRuntime.attach(host, { userId, name }, `${userId}-computer`, {
    ...fakeRuntimeStatus,
    maxTurns: 20,
    agentHandoffs,
    agents: agents.map((id) => ({ ...base, id, name: id })),
  });
}

export async function openMentions(
  agentHandoffs = 10,
  folder: string | null = null,
  options: HostOptions = {},
): Promise<{
  host: WorkspaceHost;
  ana: TestClient;
  runtime: FakeRuntime;
  pageId: string;
  folder: string;
}> {
  const used =
    folder ?? (await makeWorkspace({ "Plan.md": "Plan for the week\n" }));
  const host = await WorkspaceHost.open(used, {
    ...never,
    ...options,
    people: () => [
      { userId: "ana", name: "Ana" },
      { userId: "bo", name: "Bo" },
    ],
  });
  const ana = new TestClient(host, "ana-tab", "Ana", "ana");
  await ana.joined;
  const runtime = await attachRuntime(host, "ana", agentHandoffs);
  return {
    host,
    ana,
    runtime,
    pageId: pageIdAt(host, "Plan.md"),
    folder: used,
  };
}

export function starts(runtime: FakeRuntime): TurnStart[] {
  return runtime.sent.filter(
    (message): message is TurnStart => message.type === "turn.start",
  );
}

export async function callTool(
  runtime: FakeRuntime,
  start: TurnStart,
  name: string,
  input: Record<string, unknown>,
): Promise<void> {
  await runtime.receive({
    v: 1,
    type: "tool.call",
    chatId: start.chatId,
    turnId: start.turnId,
    requestId: randomUUID(),
    name,
    input,
  });
}

export function threadOf(start: TurnStart): string {
  const input = start.input;
  if (input.kind !== "comment") throw new Error("Not a comment turn");
  return input.threadId;
}

export function agentReplies(
  runtime: FakeRuntime,
  start: TurnStart,
  body: string,
): Promise<void> {
  return callTool(runtime, start, "comment", {
    action: "reply",
    threadId: threadOf(start),
    body,
  });
}

export async function commentOn(
  client: TestClient,
  pageId: string,
  body: string,
  threadId: string | null = null,
): Promise<string> {
  const thread = threadId ?? randomUUID();
  if (client.pageId !== pageId) await client.open(pageId);
  const common = { v: 1 as const, pageId, threadId: thread };
  await client.request(
    threadId === null
      ? {
          ...common,
          type: "comment.create",
          commentId: randomUUID(),
          anchor: { quote: "Plan", before: "", after: "" },
          body,
          toAgent: null,
        }
      : {
          ...common,
          type: "comment.reply",
          commentId: randomUUID(),
          body,
          toAgent: null,
        },
  );
  return thread;
}

export function makeJob(client: TestClient): Promise<void> {
  return client.request({
    v: 1,
    type: "job.create",
    jobId: randomUUID(),
    chatId: randomUUID(),
    agent: { runtimeId: "ana-computer", agent: "third" },
    name: "Digest",
    prompt: "Sum up the plan.",
    schedule: null,
  });
}

export function placeMention(
  client: TestClient,
  id: string,
  at = 1,
  mentionId = newMentionId(),
): Promise<void> {
  const state = client.editor();
  const link = schema.marks.link.create({
    href: mentionHref(agent(id), mentionId),
    title: null,
  });
  client.state = state.apply(
    state.tr.insert(at, [schema.text(`@${id}`, [link]), schema.text(" ")]),
  );
  return client.pushUntilConfirmed();
}

export function sendMention(
  client: TestClient,
  mentionId: string,
): Promise<void> {
  return client.request({
    v: 1,
    type: "mention.send",
    pageId: client.pageId ?? "",
    mentionId,
  });
}

export async function mentionAt(
  client: TestClient,
  id: string,
  at = 1,
  mentionId = newMentionId(),
): Promise<void> {
  await placeMention(client, id, at, mentionId);
  await sendMention(client, mentionId);
}

export function edit(
  client: TestClient,
  change: (
    state: ReturnType<TestClient["editor"]>,
  ) => ReturnType<TestClient["editor"]>["tr"],
): Promise<void> {
  client.state = client.editor().apply(change(client.editor()));
  return client.pushUntilConfirmed();
}

export function settle(host: WorkspaceHost): Promise<void> {
  return host
    .idle()
    .then(() => new Promise((resolve) => setTimeout(resolve, 50)));
}
