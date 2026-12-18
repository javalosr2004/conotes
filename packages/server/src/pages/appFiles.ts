import { lstat } from "node:fs/promises";
import { moveCheckedFile } from "@conotes/disk";
import { appDataPath } from "@conotes/protocol";
import { declaredData } from "./appData";
import { missingAsNull } from "../disk/files";
import { RequestError } from "../workspace/requestError";

export async function moveAppFiles(from: string, to: string): Promise<boolean> {
  const data = appDataPath(from);
  const destination = appDataPath(to);
  if (data === from || destination === to || data === destination)
    return moveCheckedFile(from, to);
  const existing = await missingAsNull(lstat(data));
  if (existing === null) return moveCheckedFile(from, to);
  if ((await declaredData(from)) !== null) return moveCheckedFile(from, to);
  if (await missingAsNull(lstat(destination)))
    throw new RequestError(
      "bad-message",
      "That app name already has a data file.",
    );
  if (!existing.isFile())
    throw new RequestError(
      "bad-message",
      "The app data must be a regular file.",
    );
  if (!(await moveCheckedFile(from, to))) return false;
  try {
    await moveCheckedFile(data, destination);
  } catch (error) {
    await moveCheckedFile(to, from);
    throw error;
  }
  return true;
}
