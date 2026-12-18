import { z } from "zod";
import { workspacePathSchema, workspaceIdSchema, sha256Schema } from "./ids";
import { storageOperationSchema } from "./socket/storage";

export const pluginIdSchema = z.string().regex(/^[a-z0-9-]{1,64}$/);
const path = workspacePathSchema.refine(
  (p) =>
    !/[?:#%\p{Cc}]/u.test(p) &&
    p.split("/").every((s) => s.trim() === s && !s.endsWith(".")),
  "Use plain relative paths",
);
const use = {
  description: z.string().trim().min(1).max(200),
  example: z.string().min(1).max(500).optional(),
};
const pluginNameSchema = z.string().trim().min(1).max(100);
const blocksSchema = z
  .array(
    z.strictObject({
      language: z
        .string()
        .regex(/^[a-z0-9][a-z0-9_+.-]{0,39}$/, "Use a lowercase language word"),
      ...use,
    }),
  )
  .max(10);
const inlineSchema = z
  .array(z.strictObject({ name: z.string().trim().min(1).max(60), ...use }))
  .max(10);
export const manifestSchema = z.strictObject({
  id: pluginIdSchema,
  name: pluginNameSchema,
  version: z.string().min(1).max(50),
  apiVersion: z.literal(1, {
    error:
      "This plugin needs a different CoNotes API. This version supports API 1.",
  }),
  author: z.string().max(200).optional(),
  description: z.string().max(1000).optional(),
  main: path.regex(/\.m?js$/).optional(),
  styles: path.regex(/\.css$/).optional(),
  blocks: blocksSchema.optional(),
  inline: inlineSchema.optional(),
});
export type Manifest = z.infer<typeof manifestSchema>;
export const pluginUsesSchema = z.strictObject({
  name: pluginNameSchema,
  blocks: blocksSchema,
  inline: inlineSchema,
});
export type PluginUses = z.infer<typeof pluginUsesSchema>;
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
      const [issue] = parsed.error.issues;
      const field = issue?.path.join(".") ?? "";
      ctx.addIssue({
        code: "custom",
        message: `manifest.json${field === "" ? "" : ` ${field}`}: ${issue?.message ?? "Invalid manifest"}`,
      });
      return z.NEVER;
    }
    const manifest = parsed.data;
    const missing = [manifest.main ?? "main.js", manifest.styles].find(
      (name) => name !== undefined && !names.has(name),
    );
    if (missing !== undefined) {
      ctx.addIssue({
        code: "custom",
        message: `Missing plugin script or stylesheet: ${missing}`,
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
export const proposalIdSchema = z.uuid();
export const pluginErrorLimit = 2000;
export const proposedFilesSchema = z.strictObject({
  files: z.array(
    z.strictObject({
      path,
      data: z.base64(),
      change: z.enum(["new", "changed", "same"]),
    }),
  ),
});
export type ProposedFiles = z.infer<typeof proposedFilesSchema>;
export const pluginRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("install"), bundle: pluginFilesSchema }),
  z.strictObject({ action: z.literal("review"), proposal: proposalIdSchema }),
  z.strictObject({
    action: z.literal("answer"),
    proposal: proposalIdSchema,
    install: z.boolean(),
  }),
  z.strictObject({
    action: z.literal("report"),
    id: pluginIdSchema,
    revision: sha256Schema,
    error: z.string().min(1).max(pluginErrorLimit).nullable(),
  }),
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
