import { z } from "zod";
import { workspacePathSchema } from "../ids";
import { versionField } from "./envelope";

export function appDataPath(path: string): string {
  return /\.htm$/i.test(path)
    ? `${path}.data.json`
    : path.replace(/\.html$/i, ".data.json");
}

export const storageLimit = 1024 * 1024;

export const storageOperationSchema = z.discriminatedUnion("op", [
  z.strictObject({ op: z.literal("read") }),
  z.strictObject({ op: z.literal("set"), key: z.string(), json: z.string() }),
  z.strictObject({ op: z.literal("delete"), key: z.string() }),
]);

export const storageRequestSchema = z.strictObject({
  ...versionField,
  type: z.literal("storage.request"),
  id: z.uuid(),
  path: workspacePathSchema.regex(/\.html?$/i),
  operation: storageOperationSchema,
});

export const storageResultSchema = z.strictObject({
  ...versionField,
  type: z.literal("storage.result"),
  id: z.uuid(),
  dataPath: workspacePathSchema.optional(),
  result: z.union([
    z.strictObject({ error: z.string() }),
    z.strictObject({ json: z.string() }),
  ]),
});

export const storedValueSchema = z.custom<z.core.util.JSONType>((value) => {
  const pending = [value];
  while (pending.length > 0) {
    const item = pending.pop();
    if (
      item === null ||
      typeof item === "string" ||
      typeof item === "boolean" ||
      Number.isFinite(item)
    )
      continue;
    if (typeof item !== "object") return false;
    for (const child of Object.values(item)) pending.push(child);
  }
  return true;
});
