import type { ClientMessage } from "@conotes/protocol";
import type { Subscriber } from "../sync/livePages";
import {
  createPage,
  moveItem,
  renameItem,
  setPageIcon,
} from "./pageOperations";
import type { OperationsContext } from "./pageOperations";
import { listTrash, restoreTrash, trashItem } from "./trash";

export type TreeRequest = Extract<
  ClientMessage,
  {
    type:
      | "page.create"
      | "page.rename"
      | "page.setIcon"
      | "page.move"
      | "page.trash"
      | "trash.restore"
      | "trash.list";
  }
>;

export async function answerTreeRequest(
  operations: OperationsContext,
  operate: (work: () => Promise<void>) => Promise<void>,
  listener: Subscriber,
  message: TreeRequest,
): Promise<void> {
  switch (message.type) {
    case "page.create":
      await operate(() =>
        createPage(operations, message.pageId, message.parent, message.title),
      );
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
