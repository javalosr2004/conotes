import { writtenFileSchema } from "@conotes/protocol";
import { readTextOrNull, writeAtomically } from "../disk/files";

export interface WrittenEntry {
  hash: string;
  version: number;
}

export class WrittenStore {
  private writing: Promise<void> = Promise.resolve();

  private constructor(
    private readonly path: string,
    private readonly scratchFolder: string,
    private readonly entries: Map<string, WrittenEntry>,
  ) {}

  static async load(
    path: string,
    scratchFolder: string,
  ): Promise<WrittenStore> {
    const text = await readTextOrNull(path);
    const parsed = writtenFileSchema.safeParse(
      text === null ? {} : JSON.parse(text),
    );
    const entries = Object.entries(parsed.success ? parsed.data : {});
    return new WrittenStore(path, scratchFolder, new Map(entries));
  }

  get(pageId: string): WrittenEntry | undefined {
    return this.entries.get(pageId);
  }

  async set(pageId: string, entry: WrittenEntry | null): Promise<void> {
    if (entry === null) {
      if (!this.entries.delete(pageId)) return;
    } else {
      this.entries.set(pageId, entry);
    }
    const text = `${JSON.stringify(Object.fromEntries(this.entries), null, 2)}\n`;
    const write = this.writing
      .catch(() => undefined)
      .then(async () => {
        await writeAtomically(this.scratchFolder, this.path, text);
      });
    this.writing = write;
    await write;
  }
}
