import { randomUUID } from "node:crypto";
import { canEditAs, templatesFolder } from "@conotes/core";
import { handleTool, serverTools } from "@conotes/protocol";
import type {
  PageToolName,
  ServerMessage,
  ServerToolHandler,
} from "@conotes/protocol";
import type { AgentContext, RunningTurn } from "../agents/agentContext";
import { RequestError } from "../workspace/requestError";
import { childrenFolder, pageAtPath } from "../workspace/scanTree";
import type { TreeItem } from "../workspace/scanTree";
import type { TreeRequest } from "./treeRequests";

const trashShown = 50;

type TreeContext = Pick<
  AgentContext,
  "tree" | "answerTree" | "mirrors" | "roleAt"
>;

function itemNamed(
  context: TreeContext,
  turn: RunningTurn,
  path: string,
): TreeItem {
  const tree = context.tree();
  const page = pageAtPath(tree, path);
  const item = page ? tree.byId.get(page.pageId) : tree.byPath.get(path);
  const { userId } = turn.startedBy;
  if (item !== undefined && context.roleAt(userId, item.entry.path) !== null) {
    return item;
  }
  throw new RequestError("not-found", `Nothing is at ${path} now`);
}

function pageNamed(
  context: TreeContext,
  turn: RunningTurn,
  path: string,
): { pageId: string; path: string; folder: string; title: string } {
  const { entry, folder } = itemNamed(context, turn, path);
  if (entry.kind === "page" && entry.id !== null) {
    return { pageId: entry.id, path: entry.path, folder, title: entry.title };
  }
  throw new RequestError("bad-message", `${path} is not a page`);
}

function pathNow(context: TreeContext, pageId: string): string {
  const path = context.tree().byId.get(pageId)?.entry.path;
  if (path !== undefined) return path;
  throw new RequestError("not-found", "The page is gone");
}

async function request(
  context: TreeContext,
  turn: RunningTurn,
  message: TreeRequest,
): Promise<ServerMessage[]> {
  if (!canEditAs(turn.role)) {
    throw new RequestError("forbidden", `A ${turn.role}'s agent cannot edit`);
  }
  const replies: ServerMessage[] = [];
  await context.answerTree(
    {
      clientId: `agent:${turn.turnId}`,
      userId: turn.startedBy.userId,
      name: turn.agentName,
      send: (reply) => replies.push(reply),
    },
    message,
  );
  await context.mirrors.feed.refreshed();
  return replies;
}

export function pageTools(
  context: TreeContext,
): Record<PageToolName, ServerToolHandler<RunningTurn>> {
  const parentNamed = (
    turn: RunningTurn,
    path: string | null,
  ): string | null =>
    path === null || path === templatesFolder
      ? path
      : pageNamed(context, turn, path).path;
  return {
    create_from_template: handleTool(
      serverTools.create_from_template.input,
      async (turn, { template, parent = null, title, timeZone = null }) => {
        const pageId = randomUUID();
        await request(context, turn, {
          v: 1,
          type: "page.fromTemplate",
          pageId,
          template: pageNamed(context, turn, template).path,
          parent: parentNamed(turn, parent),
          timeZone,
          ...(title === undefined ? {} : { title }),
        });
        const path = pathNow(context, pageId);
        const below = `${childrenFolder(path)}/`;
        const inside = context
          .tree()
          .items.filter(({ entry }) => entry.path.startsWith(below));
        return [
          `Created ${path}.`,
          ...(inside.length === 0
            ? []
            : ["Inside it:", ...inside.map(({ entry }) => entry.path)]),
        ].join("\n");
      },
    ),
    move_page: handleTool(
      serverTools.move_page.input,
      async (turn, { path, parent, title }) => {
        if (parent === undefined && title === undefined) {
          throw new RequestError("bad-message", "Give parent, title or both");
        }
        const page = pageNamed(context, turn, path);
        if (parent !== undefined) {
          const to = parentNamed(turn, parent);
          if ((to === null ? "" : childrenFolder(to)) !== page.folder) {
            await request(context, turn, {
              v: 1,
              type: "page.move",
              path: page.path,
              parent: to,
              index: Number.MAX_SAFE_INTEGER,
            });
          }
        }
        if (title !== undefined) {
          await request(context, turn, {
            v: 1,
            type: "page.rename",
            path: pathNow(context, page.pageId),
            title,
          });
        }
        return `The page ${page.path} is now ${pathNow(context, page.pageId)}. Links to it were updated. Use the new path from here on.`;
      },
    ),
    trash_page: handleTool(
      serverTools.trash_page.input,
      async (turn, { path }) => {
        const { entry } = itemNamed(context, turn, path);
        await request(context, turn, {
          v: 1,
          type: "page.trash",
          path: entry.path,
        });
        return `Moved ${entry.path} to the trash. restore_page puts it back.`;
      },
    ),
    list_trash: handleTool(serverTools.list_trash.input, async (turn) => {
      const replies = await request(context, turn, {
        v: 1,
        type: "trash.list",
      });
      const items = replies.flatMap((reply) =>
        reply.type === "trash.listed" ? reply.items : [],
      );
      if (items.length === 0) return "The trash is empty.";
      const more = items.length - trashShown;
      return [
        ...items
          .slice(0, trashShown)
          .map((item) => `${item.id}: ${item.path}, trashed ${item.at}`),
        ...(more > 0 ? [`${String(more)} older ones are not shown.`] : []),
      ].join("\n");
    }),
    restore_page: handleTool(
      serverTools.restore_page.input,
      async (turn, { id }) => {
        const before = new Set(context.tree().byPath.keys());
        await request(context, turn, {
          v: 1,
          type: "trash.restore",
          trashId: id,
        });
        const back = context
          .tree()
          .items.map(({ entry }) => entry.path)
          .filter(
            (path) =>
              !before.has(path) &&
              context.roleAt(turn.startedBy.userId, path) !== null,
          );
        return `Restored ${back.join(", ") || "it"}.`;
      },
    ),
  };
}
