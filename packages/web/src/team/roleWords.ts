import type { PageRole, Role } from "@conotes/protocol";

export const roleLabels: Record<Role, string> = {
  owner: "Owner",
  editor: "Can edit",
  commenter: "Can comment",
  viewer: "Can view",
};

export const pageRoles: readonly PageRole[] = ["editor", "commenter", "viewer"];

export const workspaceRoles: readonly Role[] = [
  "owner",
  "editor",
  "commenter",
  "viewer",
];
