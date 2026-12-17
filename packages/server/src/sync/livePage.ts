import { keepMentionIds, readPage, schema } from "@conotes/core";
import type { PageSource } from "@conotes/core";
import { stepJsonSchema } from "@conotes/protocol";
import type { ServerMessage, StepJson } from "@conotes/protocol";
import type { Node } from "prosemirror-model";
import { Mapping, Step } from "prosemirror-transform";
import type { StepMap } from "prosemirror-transform";
import { RequestError } from "../workspace/requestError";
import { stepsBetween } from "@conotes/core";
import type { PageLog } from "./pageLog";

export interface StepsBatch {
  version: number;
  clientId: string;
  steps: StepJson[];
  turnId?: string;
  editId?: string;
}

export interface Author {
  clientId: string;
  userId: string;
  turnId?: string;
  editId?: string;
}

export type AppliedListener = (
  page: LivePage,
  steps: readonly Step[],
  before: Node,
  author: Author,
) => void;

export interface Range {
  from: number;
  to: number;
}

export interface Conflict {
  ours: Range;
  theirs: Range;
}

export interface PageState {
  doc: Node;
  version: number;
  source: PageSource;
  disk: { hash: string | null; doc: Node };
  logBase: string | null;
}

const keptBatches = 500;
const caretSteps = 500;
const keptBatchBytes = 4 * 1024 * 1024;
const keptVersions = 8;
const maxPageSize = 4_000_000;

export function parseSteps(steps: readonly StepJson[]): Step[] {
  try {
    return steps.map((json) => Step.fromJSON(schema, json));
  } catch (error) {
    throw new RequestError("bad-message", `Unreadable step: ${String(error)}`);
  }
}

export class LivePage {
  doc: Node;
  version: number;
  source: PageSource;
  disk: { hash: string | null; doc: Node };
  writtenVersion: number | null = null;
  savedVersion = 0;
  conflicts: Conflict[] = [];
  conflictsChanged = false;
  lastEditor: string | null = null;
  applied: AppliedListener | null = null;
  private logBase: string | null;
  private readonly recent: {
    batch: StepsBatch;
    bytes: number;
    maps: StepMap[];
  }[] = [];
  private recentBytes = 0;
  private readonly written = new Map<number, Node>();

  constructor(
    readonly id: string,
    public path: string,
    private readonly log: PageLog,
    state: PageState,
  ) {
    this.doc = state.doc;
    this.version = state.version;
    this.source = state.source;
    this.disk = state.disk;
    this.logBase = state.logBase;
  }

  async applySteps(
    version: number,
    author: Author,
    steps: readonly Step[],
    newConflicts: readonly Conflict[] = [],
  ): Promise<StepsBatch> {
    const { clientId, userId } = author;
    let doc = this.doc;
    for (const step of steps) {
      const result = step.apply(doc);
      if (result.doc === null) {
        throw new RequestError("bad-message", result.failed ?? "Bad step");
      }
      doc = result.doc;
    }
    try {
      doc.check();
    } catch (error) {
      throw new RequestError("bad-message", String(error));
    }
    if (doc.content.size > maxPageSize) {
      throw new RequestError("too-large", "The page is too large");
    }
    const json = steps.map((step) => stepJsonSchema.parse(step.toJSON()));
    if (this.logBase !== null) {
      await this.log.start(this.logBase);
      this.logBase = null;
    }
    await this.log.append({ version, clientId, userId, steps: json });
    const before = this.doc;
    this.doc = doc;
    this.version = version + steps.length;
    this.lastEditor = userId;
    this.mapConflicts(steps, newConflicts);
    const batch: StepsBatch = {
      version,
      clientId,
      steps: json,
      ...(author.turnId === undefined ? {} : { turnId: author.turnId }),
      ...(author.editId === undefined ? {} : { editId: author.editId }),
    };
    const bytes = JSON.stringify(json).length;
    this.recent.push({
      batch,
      bytes,
      maps: steps.map((step) => step.getMap()),
    });
    this.recentBytes += bytes;
    while (
      this.recent.length > keptBatches ||
      (this.recent.length > 1 && this.recentBytes > keptBatchBytes)
    ) {
      this.recentBytes -= this.recent.shift()?.bytes ?? 0;
    }
    this.applied?.(this, steps, before, author);
    return batch;
  }

  async applyDoc(
    target: Node,
    author: Author,
    newConflicts: readonly Conflict[] = [],
  ): Promise<StepsBatch | null> {
    const steps = stepsBetween(this.doc, keepMentionIds(this.doc, target));
    if (steps.length === 0) return null;
    return this.applySteps(this.version, author, steps, newConflicts);
  }

  stepsSince(version: number): StepsBatch[] | null {
    if (version === this.version) return [];
    const start = this.recent.findIndex(
      (kept) => kept.batch.version === version,
    );
    return start === -1
      ? null
      : this.recent.slice(start).map((kept) => kept.batch);
  }

  mappingSince(version: number): Mapping | null {
    if (this.version - version > caretSteps) return null;
    if (version === this.version) return new Mapping();
    const start = this.recent.findIndex(
      (kept) => kept.batch.version === version,
    );
    if (start === -1) return null;
    return new Mapping(this.recent.slice(start).flatMap((kept) => kept.maps));
  }

  conflictsMessage(): ServerMessage {
    return {
      v: 1,
      type: "page.conflicts",
      pageId: this.id,
      version: this.version,
      conflicts: this.conflicts,
    };
  }

  writtenDoc(version: number | null, before?: string | null): Node {
    if (version !== null && version === this.writtenVersion) {
      return this.disk.doc;
    }
    const kept = version === null ? undefined : this.written.get(version);
    if (kept !== undefined) return kept;
    return typeof before === "string"
      ? readPage(before).markdown.doc
      : this.disk.doc;
  }

  tookIn(source: PageSource, hash: string): void {
    this.source = source;
    this.disk = { hash, doc: source.markdown.doc };
  }

  async wrote(
    source: PageSource,
    hash: string,
    content: string,
  ): Promise<void> {
    this.source = source;
    this.disk = { hash, doc: source.markdown.doc };
    this.writtenVersion = this.version;
    this.savedVersion = this.version;
    this.written.set(this.version, source.markdown.doc);
    if (this.written.size > keptVersions) {
      const oldest = this.written.keys().next().value;
      if (oldest !== undefined) this.written.delete(oldest);
    }
    await this.log.clear();
    this.logBase = content;
  }

  async discardLog(): Promise<void> {
    await this.log.clear();
  }

  private mapConflicts(
    steps: readonly Step[],
    added: readonly Conflict[],
  ): void {
    const before = JSON.stringify(this.conflicts);
    const mapping = new Mapping(steps.map((step) => step.getMap()));
    const map = (range: Range): Range => ({
      from: mapping.map(range.from, 1),
      to: mapping.map(range.to, -1),
    });
    this.conflicts = [
      ...this.conflicts.map((conflict) => ({
        ours: map(conflict.ours),
        theirs: map(conflict.theirs),
      })),
      ...added,
    ].filter(
      (conflict) =>
        conflict.ours.from < conflict.ours.to &&
        conflict.theirs.from < conflict.theirs.to,
    );
    this.conflictsChanged = JSON.stringify(this.conflicts) !== before;
  }
}
