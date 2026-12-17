import { z } from "zod";
import { runtimeIdSchema } from "../ids";
import { folderAnswerSchema, folderListRequestSchema } from "../home/folders";
import { versionField } from "./envelope";

const folderRequestAddress = { ...versionField, requestId: z.uuid() };

export const folderClientMessageSchemas = [
  z.strictObject({
    ...folderRequestAddress,
    type: z.literal("folders.list"),
    runtimeId: runtimeIdSchema,
    request: folderListRequestSchema,
  }),
] as const;

export const folderServerMessageSchemas = [
  z.strictObject({
    ...folderRequestAddress,
    type: z.literal("folders.listed"),
    answer: folderAnswerSchema,
  }),
] as const;

export const folderServerToRuntimeSchemas = [
  z.strictObject({
    ...folderRequestAddress,
    type: z.literal("folders.list"),
    request: folderListRequestSchema,
  }),
] as const;

export const folderRuntimeToServerSchemas = [
  z.strictObject({
    ...folderRequestAddress,
    type: z.literal("folders.listed"),
    answer: folderAnswerSchema,
  }),
] as const;
