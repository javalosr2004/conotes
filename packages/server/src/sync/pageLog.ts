import { mkdir, open, rm } from "node:fs/promises";
import { join } from "node:path";
import { logLineSchema } from "@conotes/protocol";
import type { LogLine } from "@conotes/protocol";
import { readTextOrNull, writeDurably } from "../disk/files";

export interface LogContents {
  base: string;
  lines: LogLine[];
}

function parsedLine(text: string): LogLine | null {
  try {
    const result = logLineSchema.safeParse(JSON.parse(text));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export class PageLog {
  private readonly linesPath: string;
  private readonly basePath: string;

  constructor(
    private readonly folder: string,
    pageId: string,
  ) {
    this.linesPath = join(folder, `${pageId}.jsonl`);
    this.basePath = join(folder, `${pageId}.base`);
  }

  async start(base: string): Promise<void> {
    await mkdir(this.folder, { recursive: true });
    await rm(this.linesPath, { force: true });
    await writeDurably(this.basePath, base);
  }

  async append(line: LogLine): Promise<void> {
    const handle = await open(this.linesPath, "a");
    try {
      await handle.appendFile(`${JSON.stringify(line)}\n`);
      await handle.datasync();
    } finally {
      await handle.close();
    }
  }

  async read(): Promise<LogContents | null> {
    const base = await readTextOrNull(this.basePath);
    if (base === null) return null;
    const text = (await readTextOrNull(this.linesPath)) ?? "";
    const lines: LogLine[] = [];
    for (const raw of text.split("\n")) {
      if (raw.trim() === "") continue;
      const line = parsedLine(raw);
      if (line === null) break;
      lines.push(line);
    }
    return { base, lines };
  }

  async clear(): Promise<void> {
    await rm(this.linesPath, { force: true });
    await rm(this.basePath, { force: true });
  }
}
