import { templatesFolder } from "@conotes/core";
import type { ClientMessage, Role } from "@conotes/protocol";

export type Requirement =
  | { on: "page"; pageId: string; role: Role }
  | { on: "path"; path: string; role: Role }
  | { on: "subtree"; path: string; role: Role }
  | { on: "workspace"; role: Role }
  | { on: "membership" };

const member: Requirement = { on: "membership" };

function onParent(parent: string | null): Requirement {
  return parent === null
    ? { on: "workspace", role: "editor" }
    : { on: "path", path: parent, role: "editor" };
}

export function requirementsOf(message: ClientMessage): Requirement[] {
  switch (message.type) {
    case "workspace.join":
    case "page.unsubscribe":
    case "search.query":
      return [];
    case "page.subscribe":
    case "presence.update":
    case "history.list":
    case "history.read":
      return [{ on: "page", pageId: message.pageId, role: "viewer" }];
    case "page.steps":
    case "history.restore":
      return [{ on: "page", pageId: message.pageId, role: "editor" }];
    case "page.create":
      return [onParent(message.parent)];
    case "page.fromTemplate":
      return [
        onParent(message.parent),
        { on: "path", path: message.template, role: "viewer" },
      ];
    case "page.saveAsTemplate":
      return [
        { on: "path", path: message.path, role: "viewer" },
        { on: "path", path: templatesFolder, role: "editor" },
      ];
    case "storage.request":
      return [
        {
          on: "path",
          path: message.path,
          role: message.operation.op === "read" ? "viewer" : "editor",
        },
      ];
    case "page.rename":
    case "page.setIcon":
      return [{ on: "path", path: message.path, role: "editor" }];
    case "page.trash":
      return [{ on: "subtree", path: message.path, role: "editor" }];
    case "page.move":
      return [
        { on: "subtree", path: message.path, role: "editor" },
        onParent(message.parent),
      ];
    case "trash.list":
    case "trash.restore":
      return [{ on: "workspace", role: "editor" }];
    case "favorite.set":
      return [member, { on: "page", pageId: message.pageId, role: "viewer" }];
    case "comment.create":
    case "comment.reply":
      return [
        { on: "page", pageId: message.pageId, role: "commenter" },
        ...(message.toAgent === null ? [] : [member]),
      ];
    case "thread.resolve":
      return [{ on: "page", pageId: message.pageId, role: "commenter" }];
    case "mention.send":
      return [member, { on: "page", pageId: message.pageId, role: "editor" }];
    case "seen.mark":
      return message.target.kind === "page"
        ? [{ on: "page", pageId: message.target.pageId, role: "viewer" }]
        : [];
    case "access.list":
    case "member.add":
    case "member.setRole":
    case "member.remove":
    case "invitation.create":
    case "invitation.revoke":
    case "link.create":
    case "link.revoke":
    case "grant.set":
      return [{ on: "workspace", role: "owner" }];
    case "chat.create":
    case "chat.open":
    case "chat.close":
    case "chat.send":
    case "chat.cancel":
    case "chat.rename":
    case "chat.setAgent":
    case "chat.delete":
    case "chat.undo":
    case "edit.moveToChat":
    case "permission.answer":
    case "question.answer":
    case "runtime.configure":
    case "runtime.forget":
    case "agent.signIn":
    case "agent.signInSecret":
    case "agent.signInCancel":
    case "job.create":
    case "job.edit":
    case "job.pause":
    case "job.webhook":
    case "job.runNow":
    case "job.delete":
    case "places.show":
      return [member];
  }
}
