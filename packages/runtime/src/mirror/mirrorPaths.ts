import { ignoreFileNames, stateFolderName } from "@conotes/core";
import { canRunCommands } from "../folders/commandFiles";

const syncedStateFiles = ["workspace.json", "order.json"];
const syncedStateFolders = ["threads", "chats"];
const windowsAlias = /:|[. ]$|^[^.]{1,6}~\d+(\.|$)/;

export function serverMayWrite(
  path: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (ignoreFileNames.some((name) => name === path)) return true;
  const [top = "", ...inside] = path.split("/");
  const names = top === stateFolderName ? inside : [top, ...inside];
  if (names.some((name) => name.startsWith("."))) return false;
  if (platform === "win32" && names.some((name) => windowsAlias.test(name))) {
    return false;
  }
  if (top !== stateFolderName) return !canRunCommands(path);
  const [name = "", ...rest] = inside;
  return rest.length === 0
    ? syncedStateFiles.includes(name)
    : syncedStateFolders.includes(name);
}
