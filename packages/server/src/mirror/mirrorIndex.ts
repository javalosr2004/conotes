import { createHash, randomUUID } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { mirrorFileLimit } from "@conotes/protocol";

export interface MirroredFile {
  seq: number;
  size: number;
  mtimeMs: number;
  sha256: string;
  text: boolean;
}

const writtenAhead = -1;
const alwaysText = /\.(md|markdown|html|htm|svg)$/i;
const strictUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export function textOf(path: string, bytes: Buffer): string | null {
  if (bytes.length > mirrorFileLimit && !alwaysText.test(path)) return null;
  if (bytes.includes(0)) return null;
  try {
    return strictUtf8.decode(bytes);
  } catch {
    return null;
  }
}

export function sha256Of(bytes: Buffer | string): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export class MirrorIndex {
  readonly epoch = randomUUID();
  private readonly files = new Map<string, MirroredFile>();
  private seq = 0;

  constructor(private readonly folder: string) {}

  get current(): number {
    return this.seq;
  }

  get(path: string): MirroredFile | undefined {
    return this.files.get(path);
  }

  entries(): IterableIterator<[string, MirroredFile]> {
    return this.files.entries();
  }

  wrote(path: string, content: string | null): MirroredFile | null {
    if (content === null) {
      this.files.delete(path);
      this.next();
      return null;
    }
    const file: MirroredFile = {
      seq: this.next(),
      size: Buffer.byteLength(content),
      mtimeMs: writtenAhead,
      sha256: sha256Of(content),
      text: true,
    };
    this.files.set(path, file);
    return file;
  }

  async refresh(paths: readonly string[]): Promise<string[]> {
    const changed: string[] = [];
    const present = new Set(paths);
    for (const [path, file] of this.files) {
      if (present.has(path)) continue;
      if (file.mtimeMs === writtenAhead && (await this.isFile(path))) continue;
      this.files.delete(path);
      this.next();
      changed.push(path);
    }
    for (const path of paths) {
      const info = await stat(join(this.folder, path)).catch(() => null);
      const known = this.files.get(path);
      if (!info?.isFile()) {
        if (known !== undefined) {
          this.files.delete(path);
          this.next();
          changed.push(path);
        }
        continue;
      }
      if (known?.mtimeMs === info.mtimeMs && known.size === info.size) continue;
      const bytes = await readFile(join(this.folder, path)).catch(() => null);
      if (bytes === null || this.files.get(path) !== known) continue;
      const sha256 = sha256Of(bytes);
      const unchanged = known?.sha256 === sha256;
      this.files.set(path, {
        seq: unchanged ? known.seq : this.next(),
        size: bytes.length,
        mtimeMs: info.mtimeMs,
        sha256,
        text: textOf(path, bytes) !== null,
      });
      if (!unchanged) changed.push(path);
    }
    return changed;
  }

  private async isFile(path: string): Promise<boolean> {
    const info = await stat(join(this.folder, path)).catch(() => null);
    return info?.isFile() === true;
  }

  private next(): number {
    this.seq += 1;
    return this.seq;
  }
}
