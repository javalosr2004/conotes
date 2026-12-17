import { join } from "node:path";
import { runtimeKeyFileSchema } from "@conotes/protocol";
import type { RuntimeKeyFile } from "@conotes/protocol";
import { newKeyPair, writeOwnerOnly } from "../connect/connections";
import { readOwnerOnly } from "./jsonFile";
import { conotesHome } from "./runtimeSettings";

export async function localKeyPair(home: string): Promise<RuntimeKeyFile> {
  const path = join(conotesHome(home), "runtime-key.json");
  const existing = await readOwnerOnly(path, runtimeKeyFileSchema);
  if (existing !== null) return existing;
  const created = newKeyPair();
  await writeOwnerOnly(home, path, created);
  return created;
}
