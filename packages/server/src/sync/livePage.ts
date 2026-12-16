import { schema } from "@conotes/core";
import type { PageSource } from "@conotes/core";
import { stepJsonSchema } from "@conotes/protocol";
import type { StepJson } from "@conotes/protocol";
import type { Node } from "prosemirror-model";
import { Mapping, Step } from "prosemirror-transform";
import { RequestError } from "../workspace/requestError";
import { stepsBetween } from "@conotes/core";
import type { PageLog } from "./pageLog";

export interface StepsBatch {
  version: number;
  clientId: string;
  steps: StepJson[];
}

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
  private logBase: string | null;
  private readonly recent: StepsBatch[] = [];
  private readonly written = new Map<number, Node>();

  constructor(
    readonly id: string,
    public path: string,
    private readonly log: PageLog,
    state: PageState,
    private readonly seenHashes: string[],
  ) {
    this.doc = state.doc;
    this.version = state.version;
    this.source = state.source;
    this.disk = state.disk;
    this.logBase = state.logBase;
    this.saw(state.disk.hash);
  }

  async applySteps(
    version: number,
    clientId: string,
    userId: string,
    steps: readonly Step[],
    newConflicts: readonly Conflict[] = [],
  ): Promise<StepsBatch> {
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
    this.doc = doc;
    this.version = version + steps.length;
    this.lastEditor = userId;
    this.mapConflicts(steps, newConflicts);
    const batch = { version, clientId, steps: json };
    this.recent.push(batch);
    if (this.recent.length > keptBatches) this.recent.shift();
    return batch;
  }

  async applyDoc(
    target: Node,
    clientId: string,
    userId: string,
    newConflicts: readonly Conflict[] = [],
  ): Promise<StepsBatch | null> {
    const steps = stepsBetween(this.doc, target);
    if (steps.length === 0) return null;
    return this.applySteps(this.version, clientId, userId, steps, newConflicts);
  }

  stepsSince(version: number): StepsBatch[] | null {
    if (version === this.version) return [];
    const start = this.recent.findIndex((batch) => batch.version === version);
    return start === -1 ? null : this.recent.slice(start);
  }

  writtenDoc(version: number | null): Node {
    if (version === null || version === this.writtenVersion) {
      return this.disk.doc;
    }
    return this.written.get(version) ?? this.disk.doc;
  }

  hasSeen(hash: string): boolean {
    return this.seenHashes.includes(hash);
  }

  tookIn(source: PageSource, hash: string): void {
    this.source = source;
    this.disk = { hash, doc: source.markdown.doc };
    this.saw(hash);
  }

  async wrote(
    source: PageSource,
    hash: string,
    content: string,
  ): Promise<void> {
    this.source = source;
    this.disk = { hash, doc: this.doc };
    this.writtenVersion = this.version;
    this.savedVersion = this.version;
    this.written.set(this.version, this.doc);
    if (this.written.size > keptVersions) {
      const oldest = this.written.keys().next().value;
      if (oldest !== undefined) this.written.delete(oldest);
    }
    this.saw(hash);
    await this.log.clear();
    this.logBase = content;
  }

  async discardLog(): Promise<void> {
    await this.log.clear();
  }

  private saw(hash: string | null): void {
    if (hash === null || this.seenHashes.includes(hash)) return;
    this.seenHashes.push(hash);
    if (this.seenHashes.length > keptVersions * 2) this.seenHashes.shift();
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
