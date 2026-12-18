import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after } from "node:test";
import type {
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import { fakeCatalog } from "../agents/fake/fakeAgentCommand";
import type { FakeAgent } from "../agents/fake/fakeAgentCommand";
import { fakeWorkspaceFiles } from "../agents/fake/scenarios";
import { Runtime } from "../runtime";
import type { RuntimePlaces } from "../places/turnPlaces";
import { sourceToolBridge } from "../tools/sourceToolBridge";

type Sent = RuntimeToServerMessage;
type Of<T extends Sent["type"]> = Extract<Sent, { type: T }>;

export async function temporaryFolder(prefix: string): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), prefix));
  after(() => rm(folder, { recursive: true, force: true }));
  return folder;
}

export class RuntimeHarness {
  readonly messages: Sent[] = [];
  private readonly waiters = new Set<() => void>();
  answer: (message: Sent) => ServerToRuntimeMessage | null = () => null;
  runtime: Runtime | null = null;

  constructor(
    readonly folder: string,
    readonly home: string,
    readonly stateDir: string,
  ) {}

  static async start(
    agents: Record<string, FakeAgent>,
    files: Record<string, string> = fakeWorkspaceFiles,
  ): Promise<RuntimeHarness> {
    const harness = new RuntimeHarness(
      await temporaryFolder("conotes-runtime-folder-"),
      await temporaryFolder("conotes-runtime-home-"),
      await temporaryFolder("conotes-runtime-state-"),
    );
    for (const [path, text] of Object.entries(files)) {
      await mkdir(dirname(join(harness.folder, path)), { recursive: true });
      await writeFile(join(harness.folder, path), text);
    }
    await harness.restart(agents);
    return harness;
  }

  async restart(
    agents: Record<string, FakeAgent>,
    options: {
      signInTimeoutMs?: number;
      signInRetryMs?: number;
      places?: RuntimePlaces;
    } = {},
  ): Promise<Runtime> {
    await this.runtime?.close();
    this.runtime = await Runtime.start({
      ...options,
      folder: this.folder,
      home: this.home,
      send: (message) => {
        this.receive(message);
      },
      toolBridge: sourceToolBridge(),
      catalog: fakeCatalog(agents, this.stateDir),
    });
    const runtime = this.runtime;
    after(() => runtime.close());
    return runtime;
  }

  send(message: ServerToRuntimeMessage): void {
    if (this.runtime === null) throw new Error("The runtime is not running");
    this.runtime.receive(message);
  }

  startTurn(
    chatId: string,
    agent: string,
    options: {
      text?: string;
      resume?: string;
      turnId?: string;
      pages?: string[];
      picks?: { model: string; effort: string };
    } = {},
  ): string {
    const turnId = options.turnId ?? randomUUID();
    this.send({
      v: 1,
      type: "turn.start",
      chatId,
      turnId,
      agent: { runtimeId: this.runtime?.id ?? "", agent, ...options.picks },
      startedBy: { userId: "local", name: "You" },
      role: "owner",
      input: {
        kind: "message",
        text: options.text ?? "Go",
        page: null,
        selection: null,
      },
      resume:
        options.resume === undefined ? null : { sessionId: options.resume },
      ...(options.pages === undefined ? {} : { pages: options.pages }),
    });
    return turnId;
  }

  wait<T extends Sent["type"]>(
    type: T,
    match: (message: Of<T>) => boolean = () => true,
    timeoutMs = 10_000,
  ): Promise<Of<T>> {
    const isType = (message: Sent): message is Of<T> => message.type === type;
    return this.waitFor(
      (message): message is Of<T> => isType(message) && match(message),
      timeoutMs,
      type,
    );
  }

  ofTurn(turnId: string): Sent[] {
    return this.messages.filter(
      (message) => "turnId" in message && message.turnId === turnId,
    );
  }

  events(turnId: string): unknown[] {
    return this.ofTurn(turnId).flatMap((message) =>
      message.type === "turn.event" ? [message.event] : [],
    );
  }

  private waitFor<T extends Sent>(
    match: (message: Sent) => message is T,
    timeoutMs: number,
    label: string,
  ): Promise<T> {
    return new Promise((resolve, reject) => {
      const check = (): boolean => {
        const found = this.messages.find(match);
        if (found === undefined) return false;
        clearTimeout(timer);
        this.waiters.delete(waiter);
        resolve(found);
        return true;
      };
      const waiter = (): void => {
        check();
      };
      const timer = setTimeout(() => {
        this.waiters.delete(waiter);
        reject(new Error(`Timed out waiting for ${label}`));
      }, timeoutMs);
      if (!check()) this.waiters.add(waiter);
    });
  }

  private receive(message: Sent): void {
    this.messages.push(message);
    for (const waiter of [...this.waiters]) waiter();
    const reply = this.answer(message);
    if (reply !== null) {
      queueMicrotask(() => {
        this.send(reply);
      });
    }
  }
}
