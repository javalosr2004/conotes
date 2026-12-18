import { randomUUID } from "node:crypto";
import {
  chmod,
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { isMarkdownName } from "@conotes/core";
import { mirrorStateFileSchema } from "@conotes/protocol";
import type { MirrorStateFile } from "@conotes/protocol";
import { respelledPath } from "../watch/knownFiles";

export interface MirrorRecord {
  hash: string;
  version: number | null;
}

const saveDelayMs = 200;

export class MirrorState {
  private timer: NodeJS.Timeout | null = null;
  private saving: Promise<void> = Promise.resolve();

  private constructor(
    private readonly folder: string,
    private readonly data: MirrorStateFile,
  ) {}

  static async load(folder: string): Promise<MirrorState> {
    await mkdir(join(folder, "bases"), { recursive: true, mode: 0o700 });
    await chmod(folder, 0o700);
    await chmod(join(folder, "bases"), 0o700);
    const text = await readFile(join(folder, "state.json"), "utf8").catch(
      () => null,
    );
    const parsed =
      text === null ? null : mirrorStateFileSchema.safeParse(JSON.parse(text));
    return new MirrorState(
      folder,
      parsed?.success === true
        ? parsed.data
        : { epoch: null, seq: 0, files: {}, listed: {} },
    );
  }

  get seq(): number {
    return this.data.seq;
  }

  get epoch(): string | null {
    return this.data.epoch;
  }

  caughtUp(epoch: string, seq: number): void {
    this.data.epoch = epoch;
    this.data.seq = seq;
    this.changed();
  }

  startOver(): void {
    this.data.epoch = null;
    this.data.seq = 0;
    this.changed();
  }

  record(path: string): MirrorRecord | undefined {
    return this.data.files[path];
  }

  paths(): string[] {
    return Object.keys(this.data.files);
  }

  listed(path: string): MirrorStateFile["listed"][string] | undefined {
    return this.data.listed[path];
  }

  async keep(
    path: string,
    record: MirrorRecord,
    text: string | null,
  ): Promise<void> {
    this.data.files[path] = record;
    Reflect.deleteProperty(this.data.listed, path);
    this.changed();
    if (isMarkdownName(path) && text !== null) {
      await writeFile(join(this.folder, "bases", record.hash), text, {
        mode: 0o600,
      });
    }
  }

  list(path: string, size: number, sha256: string): void {
    this.data.listed[path] = { size, sha256 };
    this.changed();
  }

  respell(from: string, to: string): void {
    for (const records of [this.data.files, this.data.listed]) {
      for (const [path, record] of Object.entries(records)) {
        const now = respelledPath(path, from, to);
        if (now === null) continue;
        Reflect.deleteProperty(records, path);
        Reflect.set(records, now, record);
      }
    }
    this.changed();
  }

  forget(path: string): void {
    Reflect.deleteProperty(this.data.files, path);
    Reflect.deleteProperty(this.data.listed, path);
    this.changed();
  }

  async base(path: string): Promise<string | null> {
    const record = this.data.files[path];
    if (record === undefined || !isMarkdownName(path)) return null;
    return readFile(join(this.folder, "bases", record.hash), "utf8").catch(
      () => null,
    );
  }

  async flush(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
      this.saving = this.saving.then(() => this.save());
    }
    await this.saving;
  }

  private changed(): void {
    this.timer ??= setTimeout(() => {
      this.timer = null;
      this.saving = this.saving.then(() => this.save());
    }, saveDelayMs);
  }

  private async save(): Promise<void> {
    const temporary = join(this.folder, `state.${randomUUID()}`);
    await writeFile(temporary, JSON.stringify(this.data), { mode: 0o600 });
    await rename(temporary, join(this.folder, "state.json"));
    for (const name of await readdir(join(this.folder, "bases"))) {
      const used = Object.values(this.data.files).some(
        (file) => file.hash === name,
      );
      if (!used) await rm(join(this.folder, "bases", name), { force: true });
    }
  }
}
