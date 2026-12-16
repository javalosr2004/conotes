import type { PageRole, Role } from "@conotes/protocol";

export interface PageRule {
  pageId: string;
  role: PageRole;
}

export interface Access {
  role: Role | null;
  pages: readonly PageRule[];
}

export const ownerAccess: Access = { role: "owner", pages: [] };

const rank: Record<Role, number> = {
  viewer: 0,
  commenter: 1,
  editor: 2,
  owner: 3,
};

export function atLeast(role: Role | null, needed: Role): boolean {
  return role !== null && rank[role] >= rank[needed];
}

export function lowerRole(a: Role, b: Role | null): Role | null {
  if (b === null) return null;
  return rank[a] <= rank[b] ? a : b;
}

export function roleOnPage(
  access: Access,
  chain: readonly (string | null)[],
): Role | null {
  if (access.role === "owner") return "owner";
  for (const pageId of chain) {
    if (pageId === null) continue;
    const rule = access.pages.find((page) => page.pageId === pageId);
    if (rule !== undefined) return rule.role;
  }
  return access.role;
}

export function canEditAs(role: Role | null): boolean {
  return atLeast(role, "editor");
}

export function canCommentAs(role: Role | null): boolean {
  return atLeast(role, "commenter");
}
