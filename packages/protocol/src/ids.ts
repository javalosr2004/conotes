import { z } from "zod";

export const workspaceIdSchema = z.uuid();
export const pageIdSchema = z.uuid();
export const chatIdSchema = z.uuid();
export const turnIdSchema = z.uuid();
export const threadIdSchema = z.uuid();
export const commentIdSchema = z.uuid();
export const userIdSchema = z.string().min(1).max(200);
export const runtimeIdSchema = z.string().min(1).max(200);
export const agentIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,62}$/, "agent ids are lowercase words");
export const timestampSchema = z.iso.datetime({ offset: true });
export const workspacePathSchema = z
  .string()
  .min(1)
  .max(4096)
  .refine(
    (path) =>
      !path.startsWith("/") &&
      !path.includes("\\") &&
      !path.includes("\0") &&
      path
        .split("/")
        .every((part) => part !== "" && part !== "." && part !== ".."),
    "paths are relative to the workspace and stay inside it",
  );
export const itemIdSchema = z.string().min(1).max(200);
export const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
