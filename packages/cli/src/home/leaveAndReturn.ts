import type { Connection, JoinedServerSettings } from "@conotes/protocol";
import {
  ComputerSettings,
  forgetConnection,
  joinedServerDefaults,
  leftServer,
  loadConnections,
  mirrorStateFolder,
  recordLeftServer,
  resumeFolder,
  saveConnection,
} from "@conotes/runtime";
import { realOrResolved, workspaceIdIn } from "./workspaceFolders";
import { WorkspaceList } from "./workspaceList";

async function setRules(
  home: string,
  address: string,
  rules: JoinedServerSettings | null,
): Promise<void> {
  const computer = await ComputerSettings.of(home);
  await computer.change((current) => {
    const others = Object.entries(current.servers).filter(
      ([known]) => known !== address,
    );
    const servers = Object.fromEntries(others);
    return {
      ...current,
      servers: rules === null ? servers : { ...servers, [address]: rules },
    };
  });
}

export async function leaveServer(
  home: string,
  address: string,
  token?: string,
): Promise<void> {
  const { [address]: connection } = await loadConnections(home);
  if (token !== undefined && connection?.token !== token) return;
  if (connection?.folder !== undefined) {
    const computer = await ComputerSettings.of(home);
    const { agentHandoffs } = computer.allowedFor(address);
    await recordLeftServer(home, connection.runtimeId, {
      folder: connection.folder,
      agentHandoffs,
    });
  }
  await forgetConnection(home, address, connection?.token);
  await setRules(home, address, null);
}

async function stillItsCopy(
  home: string,
  folder: string,
  workspaceId: string,
): Promise<boolean> {
  if ((await workspaceIdIn(folder)) !== workspaceId) return false;
  const real = await realOrResolved(folder);
  const others = [
    ...(await WorkspaceList.load(home)).all(),
    ...Object.values(await loadConnections(home)),
  ];
  for (const other of others) {
    if (other.folder === undefined) continue;
    if ((await realOrResolved(other.folder)) === real) return false;
  }
  return true;
}

export async function saveJoined(
  home: string,
  connection: Connection,
  address: string,
): Promise<Connection> {
  const { runtimeId, workspaceId } = connection;
  for (const [known, saved] of Object.entries(await loadConnections(home))) {
    if (saved.runtimeId === runtimeId) await leaveServer(home, known);
  }
  const left = await leftServer(home, runtimeId);
  const joined = { ...connection };
  if (left !== null && (await stillItsCopy(home, left.folder, workspaceId))) {
    await resumeFolder(mirrorStateFolder(home, runtimeId), left.folder);
    joined.folder = left.folder;
  }
  await saveConnection(home, joined, address);
  await setRules(
    home,
    address,
    left === null
      ? null
      : { ...joinedServerDefaults, agentHandoffs: left.agentHandoffs },
  );
  if (left !== null) await recordLeftServer(home, runtimeId, null);
  return joined;
}
