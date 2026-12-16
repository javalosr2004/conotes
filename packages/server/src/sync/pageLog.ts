import { logLineSchema } from "@conotes/protocol";
import type { LogLine } from "@conotes/protocol";
import type { StateFiles } from "../disk/stateFiles";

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
    private readonly state: StateFiles,
    pageId: string,
  ) {
    this.linesPath = `log/${pageId}.jsonl`;
    this.basePath = `log/${pageId}.base`;
  }

  async start(base: string): Promise<void> {
    await this.state.remove(this.linesPath);
    await this.state.write(this.basePath, base);
  }

  async append(line: LogLine): Promise<void> {
    await this.state.append(this.linesPath, `${JSON.stringify(line)}\n`);
  }

  async read(): Promise<LogContents | null> {
    const base = await this.state.read(this.basePath);
    if (base === null) return null;
    const text = (await this.state.read(this.linesPath)) ?? "";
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
    await this.state.remove(this.linesPath);
    await this.state.remove(this.basePath);
  }
}
