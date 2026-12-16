import { readPage } from "@conotes/core";
import type { ClientMessage } from "@conotes/protocol";
import type { Node } from "prosemirror-model";
import { docJson } from "../sync/livePages";
import type { LivePages, Subscriber } from "../sync/livePages";
import type { PageHistory } from "./pageHistory";

type HistoryRequest = Extract<
  ClientMessage,
  { type: "history.list" | "history.read" | "history.restore" }
>;

async function versionDoc(
  history: PageHistory,
  pageId: string,
  entryId: string,
): Promise<Node> {
  return readPage(await history.read(pageId, entryId)).markdown.doc;
}

export async function answerHistory(
  history: PageHistory,
  pages: LivePages,
  listener: Subscriber,
  message: HistoryRequest,
): Promise<void> {
  switch (message.type) {
    case "history.list":
      listener.send({
        v: 1,
        type: "history.listed",
        pageId: message.pageId,
        entries: await history.list(message.pageId),
      });
      return;
    case "history.read":
      listener.send({
        v: 1,
        type: "history.version",
        pageId: message.pageId,
        entryId: message.entryId,
        doc: docJson(
          await versionDoc(history, message.pageId, message.entryId),
        ),
      });
      return;
    case "history.restore":
      await pages.restore(
        message.pageId,
        await versionDoc(history, message.pageId, message.entryId),
        listener.userId,
      );
      return;
  }
}
