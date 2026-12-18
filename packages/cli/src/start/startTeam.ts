import { serveTeam } from "../serve";
import { releaseUpdates } from "../updates/releaseUpdates";
import type { Releases } from "../updates/releaseUpdates";
import { readyMessage, restartCode } from "../updates/supervisor";
import { runUntilStopped, shownPath } from "./terminal";

function nonEmpty(value: string | undefined): string | undefined {
  return value === "" ? undefined : value;
}

export async function startTeam(
  dataFolder: string,
  port: number,
  host: string,
  home: string,
  releases: Releases | null,
): Promise<void> {
  const publicUrl = nonEmpty(process.env.CONOTES_PUBLIC_URL);
  const restart = (): void => {
    console.log("CoNotes is restarting to update");
    server.close().then(
      () => process.exit(restartCode),
      (error: unknown) => {
        console.error(error);
        process.exit(1);
      },
    );
  };
  const server = await serveTeam({
    dataFolder,
    port,
    host,
    setupCode: nonEmpty(process.env.CONOTES_SETUP_CODE),
    trustedProxy: nonEmpty(process.env.CONOTES_TRUSTED_PROXY),
    clientIpHeader: nonEmpty(process.env.CONOTES_CLIENT_IP_HEADER),
    publicUrl,
    onOwnerSetUp: (owner) => {
      console.log(`Setup done — ${owner.name} is the owner`);
    },
    updates:
      releases === null
        ? undefined
        : releaseUpdates(
            releases,
            restart,
            nonEmpty(process.env.npm_config_registry)?.replace(/\/+$/, ""),
          ),
  });
  console.log(
    `CoNotes is serving the team data in ${shownPath(dataFolder, home)}`,
  );
  if (server.setupLink !== null) {
    console.log(`Set up the owner account at ${server.setupLink}`);
    if (["0.0.0.0", "::"].includes(host) && publicUrl === undefined) {
      console.log(
        "From another computer, replace localhost with this server's address, or set CONOTES_PUBLIC_URL",
      );
    }
  } else {
    console.log(`Open ${server.link}`);
  }
  runUntilStopped(server.close);
  process.send?.(readyMessage);
}
