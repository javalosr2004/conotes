import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { conotesHome } from "@conotes/runtime";

function exists(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "EEXIST";
}

export async function readOrCreateBrowserKey(home: string): Promise<string> {
  await mkdir(conotesHome(home), { recursive: true, mode: 0o700 });
  const path = join(conotesHome(home), "browser-key");
  const created = randomBytes(24).toString("base64url");
  try {
    await writeFile(path, `${created}\n`, { flag: "wx", mode: 0o600 });
    return created;
  } catch (error) {
    if (!exists(error)) throw error;
  }
  await chmod(path, 0o600);
  const key = (await readFile(path, "utf8")).trim();
  if (key === "")
    throw new Error(`${path} is empty. Delete it and start again`);
  return key;
}
