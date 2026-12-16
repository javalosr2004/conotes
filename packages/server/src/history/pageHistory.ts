import { randomUUID } from "node:crypto";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { historyIndexSchema } from "@conotes/protocol";
import type { HistoryEntry, HistoryIndex } from "@conotes/protocol";
import { readTextOrNull, writeAtomically } from "../disk/files";
import { RequestError } from "../workspace/requestError";

const entryIdPattern = /^[0-9a-f-]{36}$/;

type IndexEntry = HistoryIndex["entries"][number];

export class PageHistory {
  private readonly writing = new Map<string, Promise<unknown>>();

  constructor(
    private readonly folder: string,
    private readonly scratchFolder: string,
  ) {}

  async list(pageId: string): Promise<HistoryEntry[]> {
    return (await this.index(pageId)).entries.map(
      ({ id, at, by, kind, turn }) => ({
        id,
        at,
        by,
        kind,
        ...(turn === undefined ? {} : { turn }),
      }),
    );
  }

  async pageIds(): Promise<string[]> {
    const names = await readdir(this.folder).catch((): string[] => []);
    return names.filter((name) => entryIdPattern.test(name));
  }

  async entries(pageId: string): Promise<readonly IndexEntry[]> {
    return (await this.index(pageId)).entries;
  }

  snapshot(
    pageId: string,
    version: number,
    content: string,
    by: string,
    turn: HistoryEntry["turn"] | null = null,
  ): Promise<HistoryEntry | null> {
    const written = (this.writing.get(pageId) ?? Promise.resolve()).then(() =>
      this.write(pageId, version, content, by, turn),
    );
    const settled = written.catch(() => undefined);
    this.writing.set(pageId, settled);
    void settled.then(() => {
      if (this.writing.get(pageId) === settled) this.writing.delete(pageId);
    });
    return written;
  }

  private async write(
    pageId: string,
    version: number,
    content: string,
    by: string,
    turn: HistoryEntry["turn"] | null,
  ): Promise<HistoryEntry | null> {
    const index = await this.index(pageId);
    const newest = index.entries.at(-1);
    if (
      turn == null &&
      newest !== undefined &&
      (await readTextOrNull(join(this.folder, pageId, `${newest.id}.md`))) ===
        content
    ) {
      return null;
    }
    const entry: HistoryEntry = {
      id: randomUUID(),
      at: new Date().toISOString(),
      by,
      ...(turn == null ? { kind: "snapshot" } : { kind: "turn", turn }),
    };
    await mkdir(join(this.folder, pageId), { recursive: true });
    await writeFile(join(this.folder, pageId, `${entry.id}.md`), content);
    const next: HistoryIndex = {
      entries: [...index.entries, { ...entry, version }],
    };
    await writeAtomically(
      this.scratchFolder,
      join(this.folder, pageId, "index.json"),
      `${JSON.stringify(next, null, 2)}\n`,
    );
    return entry;
  }

  async read(pageId: string, entryId: string): Promise<string> {
    const known = (await this.index(pageId)).entries.some(
      (entry) => entry.id === entryId,
    );
    const content =
      known && entryIdPattern.test(entryId)
        ? await readTextOrNull(join(this.folder, pageId, `${entryId}.md`))
        : null;
    if (content === null) {
      throw new RequestError("not-found", "That version does not exist");
    }
    return content;
  }

  private async index(pageId: string): Promise<HistoryIndex> {
    const text = await readTextOrNull(join(this.folder, pageId, "index.json"));
    if (text === null) return { entries: [] };
    const parsed = historyIndexSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : { entries: [] };
  }
}
