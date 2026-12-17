import { seenMentionsFileSchema } from "@conotes/protocol";
import type { StateFiles } from "../disk/stateFiles";

const seenFile = "mentions.json";
const keptMs = 30 * 24 * 60 * 60_000;
const keptPerPage = 2000;

export class SeenMentions {
  private pages = new Map<string, Map<string, number>>();

  constructor(
    private readonly state: StateFiles,
    private readonly now: () => number = Date.now,
  ) {}

  async load(): Promise<void> {
    const text = await this.state.read(seenFile);
    let parsed: unknown = {};
    try {
      parsed = JSON.parse(text ?? "{}");
    } catch {
      console.error("The seen mentions file was not JSON; it restarts");
    }
    const file = seenMentionsFileSchema.safeParse(parsed);
    const since = this.now() - keptMs;
    this.pages = new Map(
      Object.entries(file.success ? file.data : {}).flatMap(([pageId, ids]) => {
        const kept = Object.entries(ids)
          .filter(([, at]) => at > since)
          .sort(([, a], [, b]) => a - b)
          .slice(-keptPerPage);
        return kept.length === 0 ? [] : [[pageId, new Map(kept)] as const];
      }),
    );
  }

  see(pageId: string, ids: readonly string[]): string[] {
    const now = this.now();
    const known = this.pages.get(pageId) ?? new Map<string, number>();
    const fresh = [...new Set(ids)].filter((id) => !known.has(id));
    let changed = fresh.length > 0;
    for (const id of ids) {
      known.delete(id);
      known.set(id, now);
    }
    for (const [id, at] of known) {
      if (now - at <= keptMs && known.size <= keptPerPage) break;
      known.delete(id);
      changed = true;
    }
    if (known.size === 0) this.pages.delete(pageId);
    else this.pages.set(pageId, known);
    if (changed) void this.save();
    return fresh;
  }

  private save(): Promise<void> {
    const file = Object.fromEntries(
      [...this.pages].map(([pageId, ids]) => [pageId, Object.fromEntries(ids)]),
    );
    return this.state
      .write(seenFile, `${JSON.stringify(file)}\n`)
      .catch((error: unknown) => {
        console.error("Could not save the seen mentions", error);
      });
  }
}
