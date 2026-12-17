import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, hideSqliteWarning, serveTeam } from "conotes";
import type { ConnectedRuntime } from "conotes";
import { fakeCatalog, sourceToolBridge } from "@conotes/runtime";
import { fakeAgent, lockedAgent } from "./fakeAgent";
import { TeamClock } from "./teamClock";

export interface Team {
  url: string;
  setupLink: string;
  clock: TeamClock;
  connectComputer: (
    approve: (link: string, code: string) => Promise<void>,
  ) => Promise<ConnectedRuntime>;
  reconnect: (computer: ConnectedRuntime) => Promise<ConnectedRuntime>;
  close: () => Promise<void>;
}

export const computerName = "Studio laptop";

export const teamStartsAt = "2027-01-04T08:58:00.000Z";

export async function startTeam(): Promise<Team> {
  hideSqliteWarning();
  const root = await mkdtemp(join(tmpdir(), "conotes-team-"));
  const clock = new TeamClock(Date.parse(teamStartsAt));
  const server = await serveTeam({
    dataFolder: join(root, "data"),
    host: "localhost",
    port: 0,
    hostOptions: { clock },
  });
  if (server.setupLink === null) throw new Error("A new team needs setup");
  const computers: ConnectedRuntime[] = [];
  const homes = new Map<ConnectedRuntime, string>();
  const connectFrom = async (
    home: string,
    approve: (link: string, code: string) => Promise<void>,
  ): Promise<ConnectedRuntime> => {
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
    homes.set(connected, home);
    await connected.mirror.ready();
    return connected;
  };
  return {
    url: server.url,
    setupLink: server.setupLink,
    clock,
    connectComputer: async (approve) =>
      connectFrom(await mkdtemp(join(root, "computer-")), approve),
    reconnect: async (computer) => {
      const home = homes.get(computer);
      if (home === undefined) throw new Error("Not a computer of this team");
      return connectFrom(home, () => {
        throw new Error("A paired computer reconnects without pairing");
      });
    },
    close: async () => {
      for (const computer of computers) await computer.close();
      await server.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}
