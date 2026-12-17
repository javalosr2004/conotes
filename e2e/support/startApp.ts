import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "conotes";
import { fakeCatalog, sourceToolBridge } from "@conotes/runtime";
import { claudeLikeAgent, fakeAgent, lockedAgent } from "./fakeAgent";

type HostOptions = NonNullable<Parameters<typeof serve>[0]["hostOptions"]>;

export interface App {
  url: string;
  link: string;
  folder: string;
  close: () => Promise<void>;
}

export const fixtureFolder = (fixture: string): string =>
  join(import.meta.dirname, "..", "fixtures", fixture);

export async function startApp(
  fixture: string,
  hostOptions: HostOptions = {},
): Promise<App> {
  const temporary = await mkdtemp(join(tmpdir(), "conotes-e2e-"));
  const folder = join(temporary, fixture);
  await cp(fixtureFolder(fixture), folder, { recursive: true });
  const server = await serve({
    folder,
    port: 0,
    hostOptions,
    home: join(temporary, "home"),
    command: "conotes",
    toolBridge: sourceToolBridge(),
    catalog: fakeCatalog(
      { agent: fakeAgent, claude: claudeLikeAgent, locked: lockedAgent },
      join(temporary, "agent"),
    ),
  });
  return {
    url: `${server.url}${server.start}`,
    get link() {
      return server.openLink();
    },
    folder,
    close: async () => {
      await server.close();
      await rm(temporary, { recursive: true, force: true });
    },
  };
}
