import { join } from "node:path";
import { runtimeKeyFileSchema } from "@conotes/protocol";
import type { RuntimeKeyFile } from "@conotes/protocol";
import { newKeyPair } from "../connect/connections";
import { changeOwnerOnly, readOwnerOnly } from "./jsonFile";
import { conotesHome } from "./runtimeSettings";

export async function localKeyPair(home: string): Promise<RuntimeKeyFile> {
  const path = join(conotesHome(home), "runtime-key.json");
  return (
    (await readOwnerOnly(path, runtimeKeyFileSchema)) ??
    changeOwnerOnly(path, runtimeKeyFileSchema, (current) => {
      const file = current ?? newKeyPair();
      return { file, result: file };
    })
  );
}
