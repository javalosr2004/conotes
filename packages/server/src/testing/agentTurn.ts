import { randomUUID } from "node:crypto";
import { WorkspaceHost } from "../workspace/workspaceHost";
import { FakeRuntime } from "./fakeRuntime";
import { TestClient, pageIdAt } from "./testClient";
import { makeWorkspace } from "./workspaceFolder";

const never = { saveDelayMs: 600_000, snapshotDelayMs: 600_000 };

export interface StartedTurn {
  folder: string;
  host: WorkspaceHost;
  runtime: FakeRuntime;
  ana: TestClient;
  pageId: string;
  chatId: string;
  turnId: string;
  address: { readonly v: 1; readonly chatId: string; readonly turnId: string };
}

export async function startTurn(
  files: Record<string, string>,
): Promise<StartedTurn> {
  const folder = await makeWorkspace(files);
  const host = await WorkspaceHost.open(folder, never);
  const runtime = await FakeRuntime.attach(host, {
    userId: "local",
    name: "Ana",
  });
  const ana = new TestClient(host, "ana");
  await ana.joined;
  const pageId = pageIdAt(host, "Roadmap.md");
  await ana.open(pageId);
  const chatId = randomUUID();
  const turnId = randomUUID();
  await ana.request({
    v: 1,
    type: "chat.create",
    chatId,
    agent: { runtimeId: runtime.id, agent: "fake" },
  });
  await ana.request({
    v: 1,
    type: "chat.send",
    chatId,
    turnId,
    text: "Go",
    context: null,
  });
  await runtime.waitFor("turn.start");
  const address = { v: 1, chatId, turnId } as const;
  return { folder, host, runtime, ana, pageId, chatId, turnId, address };
}
