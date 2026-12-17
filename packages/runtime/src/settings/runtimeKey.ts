import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { runtimeKeyFileSchema } from "@conotes/protocol";
import type { RuntimeKeyFile } from "@conotes/protocol";
import { newKeyPair, writeOwnerOnly } from "../connect/connections";
import { conotesHome } from "./runtimeSettings";

export async function localKeyPair(home: string): Promise<RuntimeKeyFile> {
  const path = join(conotesHome(home), "runtime-key.json");
  const text = await readFile(path, "utf8").catch(() => null);
  if (text !== null) return runtimeKeyFileSchema.parse(JSON.parse(text));
  const created = newKeyPair();
  await writeOwnerOnly(home, path, created);
  return created;
}
