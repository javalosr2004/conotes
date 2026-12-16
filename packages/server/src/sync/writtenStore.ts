import { writtenFileSchema } from "@conotes/protocol";
import type { StateFiles } from "../disk/stateFiles";

export interface WrittenEntry {
  hash: string;
  version: number;
}

const writtenFile = "written.json";

export class WrittenStore {
  private constructor(
    private readonly state: StateFiles,
    private readonly entries: Map<string, WrittenEntry>,
  ) {}

  static async load(state: StateFiles): Promise<WrittenStore> {
    const text = await state.read(writtenFile);
    const parsed = writtenFileSchema.safeParse(
      text === null ? {} : JSON.parse(text),
    );
    const entries = Object.entries(parsed.success ? parsed.data : {});
    return new WrittenStore(state, new Map(entries));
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
    await this.state.write(
      writtenFile,
      `${JSON.stringify(Object.fromEntries(this.entries), null, 2)}\n`,
    );
  }
}
