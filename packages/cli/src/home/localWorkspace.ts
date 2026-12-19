import {
  runtimeToServerMessageSchema,
  serverToRuntimeMessageSchema,
} from "@conotes/protocol";
import type { ServerToRuntimeMessage } from "@conotes/protocol";
import { Runtime } from "@conotes/runtime";
import type {
  Mirror,
  CatalogAgent,
  PlacesStore,
  ToolBridge,
} from "@conotes/runtime";
import { WorkspaceHost, localPerson } from "@conotes/server";
import type { HostOptions } from "@conotes/server";

export interface LocalWorkspaceOptions {
  home: string;
  toolBridge: ToolBridge;
  catalog?: readonly CatalogAgent[] | undefined;
  hostOptions?: HostOptions | undefined;
  places: PlacesStore;
  mirror?: Mirror;
  localTeam?: string | undefined;
}

export interface LocalWorkspace {
  host: WorkspaceHost;
  runtime: Runtime;
  close: () => Promise<void>;
}

export async function openLocalWorkspace(
  folder: string,
  options: LocalWorkspaceOptions,
): Promise<LocalWorkspace> {
  const host = await WorkspaceHost.open(folder, {
    people: () => [localPerson],
    ...options.hostOptions,
  });
  try {
    const early: ServerToRuntimeMessage[] = [];
    let runtime: Runtime | null = null;
    const link = host.attachRuntime(localPerson, {
      send: (message) => {
        const checked = serverToRuntimeMessageSchema.parse(message);
        if (runtime === null) early.push(checked);
        else runtime.receive(checked);
      },
      drained: () => Promise.resolve(),
    });
    runtime = await Runtime.start({
      folder,
      ...(options.mirror ? { mirror: options.mirror } : {}),
      home: options.home,
      toolBridge: options.toolBridge,
      places: { store: options.places, server: "local", workspaceId: host.id },
      send: (message) => {
        link
          .receive(runtimeToServerMessageSchema.parse(message))
          .catch((error: unknown) => {
            console.error("Could not handle a runtime message", error);
          });
      },
      ...(options.catalog === undefined ? {} : { catalog: options.catalog }),
      ...(options.localTeam === undefined
        ? {}
        : { localTeam: options.localTeam }),
    });
    for (const message of early.splice(0)) runtime.receive(message);
    const started = runtime;
    return {
      host,
      runtime: started,
      close: async () => {
        await started.close();
        await link.detach();
        await host.close();
      },
    };
  } catch (error) {
    await host.close();
    throw error;
  }
}
