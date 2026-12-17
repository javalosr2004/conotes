import { randomBytes } from "node:crypto";
import type { StateFiles } from "../disk/stateFiles";

export async function readOrCreateKey(state: StateFiles): Promise<string> {
  const existing = (await state.read("key"))?.trim();
  if (existing) return existing;
  const key = randomBytes(24).toString("base64url");
  await state.write("key", `${key}\n`);
  return key;
}
