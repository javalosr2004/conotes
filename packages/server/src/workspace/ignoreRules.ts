import { join } from "node:path";
import { ignoreFileNames, ignoreRule } from "@conotes/core";
import type { IgnoreRule } from "@conotes/core";
import { readTextOrNull } from "../disk/files";

export async function loadIgnoreRule(folder: string): Promise<IgnoreRule> {
  const texts = await Promise.all(
    ignoreFileNames.map((name) => readTextOrNull(join(folder, name))),
  );
  return ignoreRule(texts.map((text) => text ?? ""));
}
