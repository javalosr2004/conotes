import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, hideSqliteWarning, serveTeam } from "conotes";
import type { ConnectedRuntime } from "conotes";
import { fakeCatalog, sourceToolBridge } from "@conotes/runtime";
import { fakeAgent, lockedAgent } from "./fakeAgent";

export interface Team {
  url: string;
  setupLink: string;
  connectComputer: (
    approve: (link: string, code: string) => Promise<void>,
  ) => Promise<ConnectedRuntime>;
  close: () => Promise<void>;
}

export const computerName = "Studio laptop";

export async function startTeam(): Promise<Team> {
  hideSqliteWarning();
  const root = await mkdtemp(join(tmpdir(), "conotes-team-"));
  const server = await serveTeam({
    dataFolder: join(root, "data"),
    host: "localhost",
    port: 0,
  });
  if (server.setupLink === null) throw new Error("A new team needs setup");
  const computers: ConnectedRuntime[] = [];
  return {
    url: server.url,
    setupLink: server.setupLink,
    connectComputer: async (approve) => {
      const home = await mkdtemp(join(root, "computer-"));
      let failed: (error: unknown) => void = () => undefined;
      const failure = new Promise<never>((_resolve, reject) => {
        failed = reject;
      });
      const connecting = connect({
        server: server.url,
        home,
        mirrorRoot: join(home, "CoNotes"),
        name: computerName,
        toolBridge: sourceToolBridge(),
        catalog: fakeCatalog(
          { agent: fakeAgent, locked: lockedAgent },
          join(home, "agent"),
        ),
        pollMs: 100,
        showPairing: ({ link, code }) => {
          approve(link, code).catch(failed);
        },
      });
      const connected = await Promise.race([connecting, failure]);
      computers.push(connected);
      await connected.mirror.ready();
      return connected;
    },
    close: async () => {
      for (const computer of computers) await computer.close();
      await server.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}
