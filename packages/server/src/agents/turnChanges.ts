import { mergeBlocks } from "@conotes/core";
import type { Node } from "prosemirror-model";

export interface PageChange {
  pageId: string;
  path: string;
  before: Node;
  after: Node;
}

export interface FileChange {
  path: string;
  before: string | null;
  after: string;
}

export interface Changes {
  pages: PageChange[];
  files: FileChange[];
}

interface ChangeSet {
  pages: Map<string, PageChange>;
  files: Map<string, FileChange>;
}

interface TurnRecord {
  whole: ChangeSet;
  edits: Map<string, ChangeSet>;
  texts: Map<string, string>;
}

function emptySet(): ChangeSet {
  return { pages: new Map(), files: new Map() };
}

function childrenOf(doc: Node): Node[] {
  const children: Node[] = [];
  doc.forEach((child) => children.push(child));
  return children;
}

export function mergeKeepingOurs(base: Node, ours: Node, theirs: Node): Node {
  const blocks = mergeBlocks(
    childrenOf(base),
    childrenOf(ours),
    childrenOf(theirs),
    (a, b) => a.eq(b),
  ).flatMap((chunk) => (chunk.kind === "clean" ? chunk.blocks : chunk.ours));
  return ours.type.createAndFill(null, blocks) ?? ours;
}

function addPage(
  set: ChangeSet,
  pageId: string,
  path: string,
  before: Node,
  after: Node,
): void {
  const known = set.pages.get(pageId);
  set.pages.set(pageId, {
    pageId,
    path,
    before: known?.before ?? before,
    after:
      known === undefined
        ? after
        : mergeKeepingOurs(before, after, known.after),
  });
}

function addFile(set: ChangeSet, change: FileChange): void {
  const known = set.files.get(change.path);
  set.files.set(change.path, {
    ...change,
    before: known === undefined ? change.before : known.before,
  });
}

export class TurnChanges {
  private readonly turns = new Map<string, TurnRecord>();

  pageChanged(
    turnId: string,
    editId: string | null,
    page: { pageId: string; path: string },
    before: Node,
    after: Node,
  ): void {
    const record = this.record(turnId);
    addPage(record.whole, page.pageId, page.path, before, after);
    if (editId !== null) {
      addPage(
        this.editSet(record, editId),
        page.pageId,
        page.path,
        before,
        after,
      );
    }
  }

  fileChanged(turnId: string, editId: string | null, change: FileChange): void {
    const record = this.record(turnId);
    addFile(record.whole, change);
    if (editId !== null) addFile(this.editSet(record, editId), change);
  }

  wroteText(turnId: string, editId: string, text: string): void {
    this.record(turnId).texts.set(editId, text);
  }

  textOf(turnId: string, editId: string): string | null {
    return this.turns.get(turnId)?.texts.get(editId) ?? null;
  }

  changesOf(turnId: string, editId: string | null): Changes {
    const record = this.turns.get(turnId);
    const set = editId === null ? record?.whole : record?.edits.get(editId);
    return {
      pages: [...(set?.pages.values() ?? [])],
      files: [...(set?.files.values() ?? [])],
    };
  }

  private record(turnId: string): TurnRecord {
    const existing = this.turns.get(turnId);
    if (existing !== undefined) return existing;
    const created: TurnRecord = {
      whole: emptySet(),
      edits: new Map(),
      texts: new Map(),
    };
    this.turns.set(turnId, created);
    return created;
  }

  private editSet(record: TurnRecord, editId: string): ChangeSet {
    const existing = record.edits.get(editId);
    if (existing !== undefined) return existing;
    const created = emptySet();
    record.edits.set(editId, created);
    return created;
  }
}
