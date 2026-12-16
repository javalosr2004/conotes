import { readPage, writePage } from "@conotes/core";
import type { PageSource } from "@conotes/core";
import { turnChangesFileSchema } from "@conotes/protocol";
import type { TurnChangesFile } from "@conotes/protocol";
import type { Node } from "prosemirror-model";
import { readTextOrNull, writeAtomically } from "../disk/files";
import type { LivePage } from "../sync/livePage";
import { statePath } from "../workspace/workspaceFolder";
import type { AgentContext, RunningTurn } from "./agentContext";
import type { Changes, PageChange, TurnRecord } from "./turnChanges";

type PageLines = TurnChangesFile["pages"];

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

function recordPath(folder: string, turnId: string): string {
  return statePath(folder, "history", "turns", `${turnId}.json`);
}

export async function saveTurnRecord(
  context: AgentContext,
  turnId: string,
  record: TurnRecord,
): Promise<void> {
  const sources = new Map<string, Promise<PageSource>>();
  const sourceOf = (pageId: string): Promise<PageSource> => {
    const known = sources.get(pageId);
    if (known !== undefined) return known;
    const loading = context.pages
      .withPage(pageId, (live) => Promise.resolve(live.source))
      .catch(() => readPage(""));
    sources.set(pageId, loading);
    return loading;
  };
  const linesOf = (pages: readonly PageChange[]): Promise<PageLines> =>
    Promise.all(
      pages.map(async (page) => {
        const source = await sourceOf(page.pageId);
        return {
          pageId: page.pageId,
          path: page.path,
          before: writePage(source, page.before),
          after: writePage(source, page.after),
          tangled: page.tangled,
        };
      }),
    );
  const file: TurnChangesFile = {
    pages: await linesOf(record.pages),
    files: record.files,
    edits: await Promise.all(
      record.edits.map(async (edit) => ({
        editId: edit.editId,
        pages: await linesOf(edit.pages),
        files: edit.files,
        text: edit.text,
      })),
    ),
  };
  await writeAtomically(
    statePath(context.folder, "tmp"),
    recordPath(context.folder, turnId),
    JSON.stringify(file),
  );
}

function docOf(markdown: string): Node {
  return readPage(markdown).markdown.doc;
}

export async function readTurnRecord(
  folder: string,
  turnId: string,
  editId: string | null,
): Promise<{ changes: Changes; text: string | null }> {
  const text = await readTextOrNull(recordPath(folder, turnId));
  const parsed =
    text === null ? null : turnChangesFileSchema.safeParse(JSON.parse(text));
  const file = parsed?.success === true ? parsed.data : null;
  const set =
    editId === null
      ? file
      : (file?.edits.find((edit) => edit.editId === editId) ?? null);
  return {
    changes: {
      pages: (set?.pages ?? []).map((page) => ({
        ...page,
        before: docOf(page.before),
        after: docOf(page.after),
      })),
      files: set?.files ?? [],
    },
    text: set !== null && "text" in set ? set.text : null,
  };
}
