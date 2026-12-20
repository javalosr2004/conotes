import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "conotes";
import { fakeCatalog, releaseHold, sourceToolBridge } from "@conotes/runtime";
import {
  agentsToSetUp,
  claudeLikeAgent,
  fakeAgent,
  lockedAgent,
} from "./fakeAgent";

type HostOptions = NonNullable<Parameters<typeof serve>[0]["hostOptions"]>;

export interface App {
  url: string;
  folder: string;
  home: string;
  release: (hold: string) => Promise<void>;
  close: () => Promise<void>;
}

export const fixtureFolder = (fixture: string): string =>
  join(import.meta.dirname, "..", "fixtures", fixture);

export async function startApp(
  fixture: string,
  hostOptions: HostOptions = {},
  agents: "fake" | "to set up" = "fake",
): Promise<App> {
  const temporary = await mkdtemp(join(tmpdir(), "conotes-e2e-"));
  const folder = join(temporary, fixture);
  await cp(fixtureFolder(fixture), folder, { recursive: true });
  const home = join(temporary, "home");
  const agentState = join(temporary, "agent");
  const server = await serve({
    folder,
    port: 0,
    hostOptions,
    home,
    toolBridge: sourceToolBridge(),
    catalog: fakeCatalog(
      agents === "fake"
        ? { agent: fakeAgent, claude: claudeLikeAgent, locked: lockedAgent }
        : agentsToSetUp(temporary),
      agentState,
    ),
  });
  return {
    url: server.link,
    folder,
    home,
    release: (hold) => releaseHold(agentState, hold),
    close: async () => {
      await server.close();
      await rm(temporary, { recursive: true, force: true });
    },
  };
}
