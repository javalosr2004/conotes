import { atLeast, roleOnPage } from "@conotes/core";
import type { Access } from "@conotes/core";
import type { ClientMessage, Role, ServerMessage } from "@conotes/protocol";
import { RequestError } from "../workspace/requestError";
import { childrenFolder } from "../workspace/scanTree";
import type { Tree } from "../workspace/scanTree";
import { requirementsOf } from "./requirements";
import type { Requirement } from "./requirements";

type TreeChange = Extract<
  ServerMessage,
  { type: "tree.changed" }
>["changes"][number];

function folderOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

function joined(folder: string, name: string): string {
  return folder === "" ? name : `${folder}/${name}`;
}

export class WorkspaceAccess {
  constructor(
    private readonly accessOf: (userId: string) => Access,
    private readonly tree: () => Tree,
  ) {}

  of(userId: string): Access {
    return this.accessOf(userId);
  }

  mayJoin(userId: string): boolean {
    const access = this.accessOf(userId);
    return access.role !== null || access.pages.length > 0;
  }

  readsAll(userId: string): boolean {
    return this.accessOf(userId).role !== null;
  }

  chainOf(path: string): (string | null)[] {
    const tree = this.tree();
    const chain: (string | null)[] = [tree.byPath.get(path)?.entry.id ?? null];
    for (
      let folder = folderOf(path);
      folder !== "";
      folder = folderOf(folder)
    ) {
      const parent =
        tree.byPath.get(`${folder}.md`) ?? tree.byPath.get(folder) ?? null;
      chain.push(parent?.entry.id ?? null);
    }
    return chain;
  }

  roleAt(userId: string, path: string): Role | null {
    return roleOnPage(this.accessOf(userId), this.chainOf(path));
  }

  roleOn(userId: string, pageId: string): Role | null {
    const item = this.tree().byId.get(pageId);
    const access = this.accessOf(userId);
    if (item === undefined) {
      return roleOnPage(access, [pageId]);
    }
    return roleOnPage(access, this.chainOf(item.entry.path));
  }

  workspaceRole(userId: string): Role {
    const access = this.accessOf(userId);
    if (access.role !== null) return access.role;
    return access.pages.some((page) => page.role === "editor")
      ? "editor"
      : access.pages.some((page) => page.role === "commenter")
        ? "commenter"
        : "viewer";
  }

  check(userId: string, message: ClientMessage): void {
    for (const requirement of requirementsOf(message)) {
      this.meet(userId, requirement);
    }
  }

  visibleTo(userId: string, message: ServerMessage): ServerMessage | null {
    if (this.readsAll(userId)) return message;
    if (message.type === "tree.changed") {
      const changes = message.changes.flatMap((change) =>
        this.visibleChange(userId, change),
      );
      return changes.length === 0 ? null : { ...message, changes };
    }
    if ("pageId" in message && typeof message.pageId === "string") {
      return this.roleOn(userId, message.pageId) === null ? null : message;
    }
    return message;
  }

  treeFor(userId: string): Tree["items"] {
    const items = this.tree().items;
    if (this.readsAll(userId)) return items;
    return items.filter(
      (item) => this.roleAt(userId, item.entry.path) !== null,
    );
  }

  private visibleChange(userId: string, change: TreeChange): TreeChange[] {
    if (change.kind === "upserted") {
      return this.roleAt(userId, change.entry.path) === null ? [] : [change];
    }
    if (change.kind === "removed") {
      return this.roleAt(userId, change.path) === null ? [] : [change];
    }
    const names = change.names.filter(
      (name) => this.roleAt(userId, joined(change.folder, name)) !== null,
    );
    return names.length === 0 ? [] : [{ ...change, names }];
  }

  private meet(userId: string, requirement: Requirement): void {
    const access = this.accessOf(userId);
    if (requirement.on === "membership") {
      if (access.role === null) {
        throw new RequestError(
          "forbidden",
          "Only members of this workspace can do that",
        );
      }
      return;
    }
    const role =
      requirement.on === "workspace"
        ? access.role
        : requirement.on === "page"
          ? this.roleOn(userId, requirement.pageId)
          : this.roleAt(userId, requirement.path);
    if (role === null && requirement.on !== "workspace") {
      throw new RequestError("not-found", "No such page");
    }
    const below =
      requirement.on === "subtree" ? this.pathsBelow(requirement.path) : [];
    if (
      !atLeast(role, requirement.role) ||
      below.some(
        (path) => !atLeast(this.roleAt(userId, path), requirement.role),
      )
    ) {
      throw new RequestError("forbidden", refusal(requirement.role));
    }
  }

  private pathsBelow(path: string): string[] {
    const item = this.tree().byPath.get(path);
    if (item?.entry.kind !== "page") return [];
    const folder = `${childrenFolder(path)}/`;
    return this.tree()
      .items.filter((other) => other.entry.path.startsWith(folder))
      .map((other) => other.entry.path);
  }
}

function refusal(needed: Role): string {
  switch (needed) {
    case "owner":
      return "Only an owner can do that";
    case "editor":
      return "You can only read here";
    case "commenter":
      return "You can only read here, not comment";
    case "viewer":
      return "You cannot open this page";
  }
}
