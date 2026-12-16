import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hideSqliteWarning, serveTeam } from "@conotes/cli";

export interface Team {
  url: string;
  setupLink: string;
  close: () => Promise<void>;
}

export async function startTeam(): Promise<Team> {
  hideSqliteWarning();
  const dataFolder = await mkdtemp(join(tmpdir(), "conotes-team-"));
  const server = await serveTeam({
    dataFolder,
    host: "localhost",
    port: 0,
  });
  if (server.setupLink === null) throw new Error("A new team needs setup");
  return {
    url: server.url,
    setupLink: server.setupLink,
    close: async () => {
      await server.close();
      await rm(dataFolder, { recursive: true, force: true });
    },
  };
}
