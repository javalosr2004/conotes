import { z } from "zod";

const pathSchema = z.string().min(1);

const toolCallContentSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("diff"),
    path: pathSchema,
    oldText: z.string().nullable(),
    newText: z.string(),
  }),
  z.strictObject({
    type: z.literal("content"),
    content: z.strictObject({ type: z.literal("text"), text: z.string() }),
  }),
]);

const locationSchema = z.strictObject({ path: pathSchema });

const toolKindSchema = z.enum([
  "read",
  "edit",
  "delete",
  "move",
  "search",
  "execute",
  "think",
  "fetch",
  "switch_mode",
  "other",
]);

const toolCallIdSchema = z.string().min(1);

const updateStepSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("userText"), text: z.string() }),
  z.strictObject({ type: z.literal("text"), text: z.string() }),
  z.strictObject({ type: z.literal("thought"), text: z.string() }),
  z.strictObject({
    type: z.literal("toolCall"),
    toolCallId: toolCallIdSchema,
    title: z.string(),
    kind: toolKindSchema,
    name: z.string().exactOptional(),
    rawInput: z.unknown().exactOptional(),
    content: z.array(toolCallContentSchema).exactOptional(),
    locations: z.array(locationSchema).exactOptional(),
  }),
  z.strictObject({
    type: z.literal("toolCallUpdate"),
    toolCallId: toolCallIdSchema,
    status: z
      .enum(["pending", "in_progress", "completed", "failed"])
      .exactOptional(),
    title: z.string().exactOptional(),
    rawInput: z.unknown().exactOptional(),
    content: z.array(toolCallContentSchema).exactOptional(),
    locations: z.array(locationSchema).exactOptional(),
  }),
]);

const actionStepSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("permission"),
    toolCallId: toolCallIdSchema,
    title: z.string(),
    kind: toolKindSchema.exactOptional(),
    locations: z.array(locationSchema).exactOptional(),
  }),
  z.strictObject({ type: z.literal("sayMode") }),
  z.strictObject({ type: z.literal("sayChoices") }),
  z.strictObject({ type: z.literal("sayWhere") }),
  z.strictObject({
    type: z.literal("writeFile"),
    path: pathSchema,
    content: z.string(),
  }),
  z.strictObject({
    type: z.literal("renameFile"),
    from: pathSchema,
    to: pathSchema,
  }),
  z.strictObject({ type: z.literal("readFile"), path: pathSchema }),
  z.strictObject({
    type: z.literal("editFile"),
    path: pathSchema,
    oldText: z.string().min(1),
    newText: z.string(),
  }),
  z.strictObject({
    type: z.literal("pause"),
    ms: z.number().int().min(0).max(60_000),
  }),
  z.strictObject({
    type: z.literal("hold"),
    name: z.string().regex(/^[\w-]+$/),
  }),
  z.strictObject({
    type: z.literal("callTool"),
    toolCallId: toolCallIdSchema,
    server: z.string().min(1),
    tool: z.string().min(1),
    input: z.record(z.string(), z.unknown()),
  }),
  z.strictObject({ type: z.literal("fail"), message: z.string().min(1) }),
  z.strictObject({
    type: z.literal("rawEvent"),
    event: z.looseObject({ type: z.string() }),
  }),
]);

export const scenarioSchema = z.strictObject({
  steps: z.array(z.union([updateStepSchema, actionStepSchema])),
  updateDelayMs: z.number().int().min(0).max(10_000).exactOptional(),
});

export const sessionRecordSchema = z.strictObject({
  cwd: z.string().min(1),
  additionalDirectories: z.array(z.string().min(1)).optional(),
  history: z.array(updateStepSchema),
  mcpServers: z.array(z.unknown()),
  meta: z.unknown().optional(),
});

export type Scenario = z.infer<typeof scenarioSchema>;
export type ScenarioStep = Scenario["steps"][number];
export type UpdateStep = z.infer<typeof updateStepSchema>;
export type SessionRecord = z.infer<typeof sessionRecordSchema>;
