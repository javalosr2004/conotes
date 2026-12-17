import { open } from "node:fs/promises";
import type { z } from "zod";

async function read<T>(
  path: string,
  schema: z.ZodType<T>,
  ownerOnly: boolean,
): Promise<T | null> {
  try {
    const file = await open(path, "r").catch((error: unknown) => {
      const missing =
        error instanceof Error && "code" in error && error.code === "ENOENT";
      if (missing) return null;
      throw error;
    });
    if (file === null) return null;
    try {
      if (ownerOnly && ((await file.stat()).mode & 0o077) !== 0) {
        await file.chmod(0o600);
      }
      return schema.parse(JSON.parse(await file.readFile("utf8")));
    } finally {
      await file.close();
    }
  } catch (error) {
    throw new Error(`Could not read ${path}: ${String(error)}`, {
      cause: error,
    });
  }
}

export function readJsonFile<T>(
  path: string,
  schema: z.ZodType<T>,
): Promise<T | null> {
  return read(path, schema, false);
}

export function readOwnerOnly<T>(
  path: string,
  schema: z.ZodType<T>,
): Promise<T | null> {
  return read(path, schema, true);
}
