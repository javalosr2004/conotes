import { mergeDoc } from "@conotes/core";
import type { Node } from "prosemirror-model";

export interface PageChange {
  pageId: string;
  path: string;
  before: Node;
  after: Node;
  tangled: boolean;
}

export interface FileChange {
  path: string;
  before: string | null;
  after: string;
}

export interface SeenFileChange {
  path: string;
  before: string | null | undefined;
  after: string;
}

export interface Changes {
  pages: PageChange[];
  files: FileChange[];
  tooLarge: string[];
}

export interface EditChanges extends Changes {
  editId: string;
  text: string | null;
}

export interface TurnRecord extends Changes {
  edits: EditChanges[];
}

interface ChangeSet {
  pages: Map<string, PageChange>;
  files: Map<string, FileChange>;
  tooLarge: Set<string>;
}

interface RunningRecord {
  whole: ChangeSet;
  edits: Map<string, ChangeSet>;
  texts: Map<string, string>;
}

function emptySet(): ChangeSet {
  return { pages: new Map(), files: new Map(), tooLarge: new Set() };
}

function addPage(
  set: ChangeSet,
  page: { pageId: string; path: string },
  before: Node,
  after: Node,
): void {
  const known = set.pages.get(page.pageId);
  if (known === undefined) {
    set.pages.set(page.pageId, { ...page, before, after, tangled: false });
    return;
  }
  const own = mergeDoc(before, after, known.after);
  set.pages.set(page.pageId, {
    ...page,
    before: known.before,
    after: own.doc,
    tangled: known.tangled || own.conflicts.length > 0,
  });
}

function addFile(set: ChangeSet, change: SeenFileChange): void {
  if (set.tooLarge.has(change.path)) return;
  const known = set.files.get(change.path);
  const before = known === undefined ? change.before : known.before;
  if (before === undefined) set.tooLarge.add(change.path);
  else set.files.set(change.path, { ...change, before });
}

function listed(set: ChangeSet | undefined): Changes {
  return {
    pages: [...(set?.pages.values() ?? [])],
    files: [...(set?.files.values() ?? [])],
    tooLarge: [...(set?.tooLarge ?? [])],
  };
}

export function combineChanges(earlier: Changes, later: Changes): Changes {
  const set = emptySet();
  for (const changes of [earlier, later]) {
    for (const page of changes.pages) {
      addPage(
        set,
        { pageId: page.pageId, path: page.path },
        page.before,
        page.after,
      );
      const current = set.pages.get(page.pageId);
      if (current && page.tangled) current.tangled = true;
    }
    for (const file of changes.files) addFile(set, file);
    for (const path of changes.tooLarge) set.tooLarge.add(path);
  }
  return listed(set);
}

export class TurnChanges {
  private readonly turns = new Map<string, RunningRecord>();

  pageChanged(
    turnId: string,
    editId: string | null,
    page: { pageId: string; path: string },
    before: Node,
    after: Node,
  ): void {
    const record = this.record(turnId);
    addPage(record.whole, page, before, after);
    if (editId !== null) {
      addPage(this.editSet(record, editId), page, before, after);
    }
  }

  fileChanged(
    turnId: string,
    editId: string | null,
    change: SeenFileChange,
  ): void {
    const record = this.record(turnId);
    addFile(record.whole, change);
    if (editId !== null) addFile(this.editSet(record, editId), change);
  }

  wroteText(turnId: string, editId: string, text: string): void {
    this.record(turnId).texts.set(editId, text);
  }

  finish(turnId: string): TurnRecord | null {
    const record = this.turns.get(turnId);
    this.turns.delete(turnId);
    if (record === undefined) return null;
    const editIds = new Set([...record.edits.keys(), ...record.texts.keys()]);
    return {
      ...listed(record.whole),
      edits: [...editIds].map((editId) => ({
        editId,
        ...listed(record.edits.get(editId)),
        text: record.texts.get(editId) ?? null,
      })),
    };
  }

  private record(turnId: string): RunningRecord {
    const existing = this.turns.get(turnId);
    if (existing !== undefined) return existing;
    const created: RunningRecord = {
      whole: emptySet(),
      edits: new Map(),
      texts: new Map(),
    };
    this.turns.set(turnId, created);
    return created;
  }

  private editSet(record: RunningRecord, editId: string): ChangeSet {
    const existing = record.edits.get(editId);
    if (existing !== undefined) return existing;
    const created = emptySet();
    record.edits.set(editId, created);
    return created;
  }
}
