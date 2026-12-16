import { z } from "zod";

export const roleSchema = z.enum(["owner", "editor", "commenter", "viewer"]);
export const pageRoleSchema = z.enum(["editor", "commenter", "viewer"]);
export const secretTokenSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/, "tokens are 32 random bytes in base64url");
export const emailSchema = z.email().max(320);
export const personNameSchema = z.string().trim().min(1).max(100);
export const newPasswordSchema = z.string().min(8).max(200);

export type Role = z.infer<typeof roleSchema>;
export type PageRole = z.infer<typeof pageRoleSchema>;
