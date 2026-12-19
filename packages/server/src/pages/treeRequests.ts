import type { ClientMessage } from "@conotes/protocol";
import { answerStorage } from "../workspace/storage";
import type { Listener } from "../workspace/tabs";
import {
  createPage,
  moveItem,
  renameItem,
  setPageIcon,
} from "./pageOperations";
import type { OperationsContext } from "./pageOperations";
import { createFromTemplate, saveAsTemplate } from "./templates";
import { listTrash, restoreTrash, trashItem } from "./trash";

const treeRequestTypes = [
  "storage.request",
  "page.create",
  "page.fromTemplate",
  "page.saveAsTemplate",
  "page.rename",
  "page.setIcon",
  "page.move",
  "page.trash",
  "trash.restore",
  "trash.list",
] as const;

export type TreeRequest = Extract<
  ClientMessage,
  { type: (typeof treeRequestTypes)[number] }
>;

const treeRequestNames = new Set<string>(treeRequestTypes);

export function isTreeRequest(message: ClientMessage): message is TreeRequest {
  return treeRequestNames.has(message.type);
}

export type AnswerTree = (
  listener: Listener,
  message: TreeRequest,
) => Promise<void>;

export async function answerTreeRequest(
  operations: OperationsContext,
  operate: (work: () => Promise<void>) => Promise<void>,
  listener: Listener,
  message: TreeRequest,
): Promise<void> {
  switch (message.type) {
    case "storage.request":
      return operate(() => answerStorage(operations, listener, message));
    case "page.create":
      await operate(() =>
        createPage(operations, message.pageId, message.parent, message.title),
      );
      return;
    case "page.fromTemplate":
      await operate(() =>
        createFromTemplate(operations, listener.userId, message),
      );
      return;
    case "page.saveAsTemplate":
      await operate(() => saveAsTemplate(operations, listener.userId, message));
      return;
    case "page.rename":
      await operate(() => renameItem(operations, message.path, message.title));
      return;
    case "page.setIcon":
      await operate(() => setPageIcon(operations, message.path, message.icon));
      return;
    case "page.move":
      await operate(() =>
        moveItem(operations, message.path, message.parent, message.index),
      );
      return;
    case "page.trash":
      await operate(() => trashItem(operations, message.path));
      return;
    case "trash.restore":
      await operate(() => restoreTrash(operations, message.trashId));
      return;
    case "trash.list":
      listener.send({
        v: 1,
        type: "trash.listed",
        items: await listTrash(operations.root),
      });
      return;
  }
}
