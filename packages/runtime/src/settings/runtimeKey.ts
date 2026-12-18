import { createHmac } from "node:crypto";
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

export async function computerHeader(
  home: string,
  origin: string,
): Promise<{ "X-CoNotes-Computer": string }> {
  const { privateKey } = await localKeyPair(home);
  const proof = createHmac("sha256", privateKey)
    .update(origin)
    .digest("base64url");
  return { "X-CoNotes-Computer": proof };
}
