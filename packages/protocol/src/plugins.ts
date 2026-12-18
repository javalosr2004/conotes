import { z } from "zod";
import { workspacePathSchema, workspaceIdSchema, sha256Schema } from "./ids";
import { storageOperationSchema } from "./socket/storage";

export const pluginIdSchema = z.string().regex(/^[a-z0-9-]{1,64}$/);
const path = workspacePathSchema.refine(
  (p) =>
    !/[?:#%]/.test(p) &&
    p.split("/").every((s) => s.trim() === s && !s.endsWith(".")),
  "Use plain relative paths",
);
export const manifestSchema = z.strictObject({
  id: pluginIdSchema,
  name: z.string().trim().min(1),
  version: z.string().min(1),
  apiVersion: z.literal(1, {
    error:
      "This plugin needs a different CoNotes API. This version supports API 1.",
  }),
  author: z.string().optional(),
  description: z.string().optional(),
  main: path.regex(/\.m?js$/).optional(),
  styles: path.regex(/\.css$/).optional(),
});
export type Manifest = z.infer<typeof manifestSchema>;
export const pluginLimit = 5 * 1024 * 1024;
export const pluginFilesSchema = z
  .array(z.strictObject({ path, data: z.base64() }))
  .max(200)
  .transform((files, ctx) => {
    const names = new Set<string>();
    let size = 0;
    for (const file of files) {
      names.add(file.path);
      size += atob(file.data).length;
    }
    const source = files.find((f) => f.path === "manifest.json");
    if (names.size !== files.length || size > pluginLimit || !source) {
      ctx.addIssue({
        code: "custom",
        message:
          "Include manifest.json and up to 200 unique files totaling at most 5 MB.",
      });
      return z.NEVER;
    }
    let value: unknown;
    try {
      value = JSON.parse(
        new TextDecoder().decode(
          Uint8Array.from(atob(source.data), (c) => c.charCodeAt(0)),
        ),
      );
    } catch {
      value = null;
    }
    const parsed = manifestSchema.safeParse(value);
    if (!parsed.success) {
      ctx.addIssue({
        code: "custom",
        message: parsed.error.issues[0]?.message ?? "Invalid manifest",
      });
      return z.NEVER;
    }
    const manifest = parsed.data;
    if (
      !names.has(manifest.main ?? "main.js") ||
      (manifest.styles && !names.has(manifest.styles))
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Missing plugin script or stylesheet",
      });
      return z.NEVER;
    }
    return { files, manifest };
  });
export const pluginListSchema = z.array(
  z.strictObject({
    manifest: manifestSchema,
    enabled: z.boolean(),
    root: z.string().regex(/^\/api\/plugins\/[a-z0-9-]+\/[a-f0-9]{64}\/$/),
  }),
);
export type InstalledPlugin = z.infer<typeof pluginListSchema>[number];
export const pluginRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("install"), bundle: pluginFilesSchema }),
  z.strictObject({
    action: z.literal("toggle"),
    id: pluginIdSchema,
    enabled: z.boolean(),
  }),
  z.strictObject({
    action: z.literal("remove"),
    id: pluginIdSchema,
    erase: z.boolean(),
  }),
  z.strictObject({
    action: z.literal("storage"),
    id: pluginIdSchema,
    workspace: workspaceIdSchema,
    scope: z.enum(["mine", "shared"]),
    operation: storageOperationSchema,
  }),
]);
export const savedPluginSchema = z.strictObject({
  bundle: pluginFilesSchema,
  enabled: z.boolean(),
  revision: sha256Schema,
});
