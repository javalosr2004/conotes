import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { mirrorFileLimit } from "@conotes/protocol";
import type { StateFiles } from "../disk/stateFiles";

export interface MirroredFile {
  seq: number;
  size: number;
  mtimeMs: number;
  sha256: string;
  text: boolean;
}

const seqFile = "seq";
const writtenAhead = -1;
const seqReserve = 10_000;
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
  private readonly files = new Map<string, MirroredFile>();

  private constructor(
    private readonly folder: string,
    private readonly state: StateFiles,
    private seq: number,
    private reserved: number,
  ) {}

  static async open(folder: string, state: StateFiles): Promise<MirrorIndex> {
    const stored = Number((await state.read(seqFile)) ?? "0");
    const start = Number.isSafeInteger(stored) && stored > 0 ? stored : 0;
    const index = new MirrorIndex(folder, state, start, start + seqReserve);
    await state.write(seqFile, `${String(index.reserved)}\n`);
    return index;
  }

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
    if (this.seq > this.reserved - seqReserve / 2) {
      this.reserved += seqReserve;
      this.state
        .write(seqFile, `${String(this.reserved)}\n`)
        .catch((error: unknown) => {
          console.error("Could not keep the mirror sequence", error);
        });
    }
    return this.seq;
  }
}
