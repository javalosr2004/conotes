import type {
  RuntimeStatus,
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import type { RuntimeConnection } from "../agents/runtimeInbox";
import type { Person } from "../agents/runtimes";
import type { WorkspaceHost } from "../workspace/workspaceHost";
import { eventually } from "./workspaceFolder";

type Of<T extends ServerToRuntimeMessage["type"]> = Extract<
  ServerToRuntimeMessage,
  { type: T }
>;

export const fakeRuntimeStatus: RuntimeStatus = {
  name: "Test computer",
  local: true,
  folder: "/tmp/notes",
  permissionDefault: "ask",
  agentHandoffs: 10,
  membersUnlimited: false,
  shared: false,
  maxTurns: 4,
  agents: [
    {
      id: "fake",
      name: "Fake",
      state: "ready",
      installable: false,
      custom: false,
      models: [],
      efforts: [],
    },
  ],
};

export const fakeRuntimeKey =
  "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEFe9KzI5FwFINKJ2JvL+cqMznamZtNQYTWhd+nnSI4LO19IVAHdPwbR6BhWFFq2opXP031SFpRd9CWaVVQt1iOA==";

export class FakeRuntime {
  readonly sent: ServerToRuntimeMessage[] = [];
  private readonly connection: RuntimeConnection;

  private constructor(
    host: WorkspaceHost,
    owner: Person,
    readonly id: string,
    mirrored: boolean,
    private status: RuntimeStatus,
  ) {
    this.connection = host.computers.attach(
      owner,
      {
        send: (message) => this.sent.push(message),
        drained: () => Promise.resolve(),
      },
      mirrored,
    );
  }

  static async attach(
    host: WorkspaceHost,
    owner: Person,
    id = "test-computer",
    status: RuntimeStatus = fakeRuntimeStatus,
    mirrored = false,
  ): Promise<FakeRuntime> {
    const runtime = new FakeRuntime(host, owner, id, mirrored, status);
    await runtime.receive({
      v: 1,
      type: "runtime.hello",
      runtimeId: id,
      publicKey: fakeRuntimeKey,
      status,
    });
    return runtime;
  }

  share(shared: boolean): Promise<void> {
    this.status = { ...this.status, shared };
    return this.receive({ v: 1, type: "runtime.status", status: this.status });
  }

  receive(message: RuntimeToServerMessage): Promise<void> {
    return this.connection.receive(message);
  }

  detach(): Promise<void> {
    return this.connection.detach();
  }

  waitFor<T extends ServerToRuntimeMessage["type"]>(
    type: T,
    match: (message: Of<T>) => boolean = () => true,
  ): Promise<Of<T>> {
    const isType = (message: ServerToRuntimeMessage): message is Of<T> =>
      message.type === type;
    return eventually(() =>
      this.sent.find(
        (message): message is Of<T> => isType(message) && match(message),
      ),
    );
  }
}

export async function reportFile(
  host: WorkspaceHost,
  message: RuntimeToServerMessage,
): Promise<void> {
  const runtime = await FakeRuntime.attach(
    host,
    { userId: "local", name: "You" },
    "disk-reporter",
  );
  await runtime.receive(message);
}
