import type { Connection } from "@conotes/protocol";
import {
  ComputerSettings,
  forgetConnection,
  leftServer,
  loadConnections,
  mirrorStateFolder,
  recordLeftServer,
  resumeFolder,
  saveConnection,
} from "@conotes/runtime";
import { realOrResolved, workspaceIdIn } from "./workspaceFolders";
import { WorkspaceList } from "./workspaceList";

export async function leaveServer(
  home: string,
  address: string,
): Promise<void> {
  const { [address]: connection } = await loadConnections(home);
  const computer = await ComputerSettings.of(home);
  const settings = computer.current.servers[address];
  if (connection?.folder !== undefined) {
    await recordLeftServer(home, connection.runtimeId, {
      folder: connection.folder,
      ...(settings === undefined ? {} : { settings }),
    });
  }
  await forgetConnection(home, address);
  if (settings !== undefined) {
    await computer.change((current) => ({
      ...current,
      servers: Object.fromEntries(
        Object.entries(current.servers).filter(([known]) => known !== address),
      ),
    }));
  }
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
  if (left === null) return joined;
  const { settings } = left;
  if (settings !== undefined) {
    const computer = await ComputerSettings.of(home);
    await computer.change((current) => ({
      ...current,
      servers: { ...current.servers, [address]: settings },
    }));
  }
  await recordLeftServer(home, runtimeId, null);
  return joined;
}
