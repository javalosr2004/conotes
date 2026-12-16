import { readPage, writePage } from "@conotes/core";
import type { TurnState } from "@conotes/core";
import type { Node } from "prosemirror-model";
import type { LivePage } from "../sync/livePage";
import type { AgentContext, RunningTurn } from "./agentContext";
import type { Changes, PageChange } from "./turnChanges";

export function snapshotBeforeTurn(
  context: AgentContext,
  turn: RunningTurn,
  page: LivePage,
  before: Node,
  stepCount: number,
): void {
  context.history
    .snapshot(
      page.id,
      page.version - stepCount,
      writePage(page.source, before),
      turn.startedBy.userId,
    )
    .then(
      (entry) => {
        if (entry === null) return;
        context.broadcast({
          v: 1,
          type: "history.added",
          pageId: page.id,
          entry,
        });
      },
      (error: unknown) => {
        console.error("Could not keep the page before an agent turn", error);
      },
    );
}

function editsOn(
  context: AgentContext,
  turn: TurnState,
  pageId: string,
): { editId: string; version: number }[] {
  return turn.parts.flatMap((part) =>
    part.kind === "edit" &&
    part.version !== null &&
    context.pageAt(part.path)?.pageId === pageId
      ? [{ editId: part.editId, version: part.version }]
      : [],
  );
}

async function pageChangeOf(
  context: AgentContext,
  turn: TurnState,
  pageId: string,
  editId: string | null,
): Promise<PageChange | null> {
  const entries = await context.history.entries(pageId);
  const at = entries.findIndex((entry) => entry.turn?.turnId === turn.turnId);
  const after = entries[at];
  const path = context.pathOf(pageId);
  if (after === undefined || path === null) return null;
  const edits = editsOn(context, turn, pageId).filter(
    (edit) => editId === null || edit.editId === editId,
  );
  const first = Math.min(after.version, ...edits.map((edit) => edit.version));
  if (editId !== null && edits.length === 0) return null;
  const before = entries
    .slice(0, at)
    .findLast((entry) => entry.version < first);
  if (before === undefined) return null;
  const docOf = async (entryId: string): Promise<Node> =>
    readPage(await context.history.read(pageId, entryId)).markdown.doc;
  return {
    pageId,
    path,
    before: await docOf(before.id),
    after: await docOf(after.id),
  };
}

export async function changesFromHistory(
  context: AgentContext,
  turn: TurnState,
  editId: string | null,
): Promise<{ changes: Changes; shared: string[] }> {
  const pages: PageChange[] = [];
  for (const pageId of await context.history.pageIds()) {
    const change = await pageChangeOf(context, turn, pageId, editId);
    if (change !== null) pages.push(change);
  }
  const shared = pages.flatMap((page) =>
    editId !== null && editsOn(context, turn, page.pageId).length > 1
      ? [page.path]
      : [],
  );
  return { changes: { pages, files: [] }, shared };
}
