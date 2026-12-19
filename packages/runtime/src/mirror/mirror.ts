import { mkdir, realpath, stat } from "node:fs/promises";
import { basename, dirname, join, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  isMarkdownName,
  isStatePath,
  stateFolderName,
  mirrorReport,
} from "@conotes/core";
import {
  makeCheckedFolders,
  otherSpelling,
  readCheckedFile,
  removeCheckedFile,
  replaceCheckedFile,
  replaceCheckedFileIfUnchanged,
  respellChecked,
} from "@conotes/disk";
import { mirrorFileLimit } from "@conotes/protocol";
import type {
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import { hashText, idOf, readForSync } from "../watch/folderState";
import type { KnownFile } from "../watch/folderState";
import { watchFolder } from "../watch/watchFolder";
import type {
  FileReport,
  FolderWatcher,
  SyncedWatcher,
} from "../watch/watchFolder";
import { canRunCommands } from "../folders/commandFiles";
import { Explained } from "../sentErrors";
import { copyName } from "./copyName";
import { serverMayWrite } from "./mirrorPaths";
import { MirrorState } from "./mirrorState";
import { realOf, within } from "../turns/pathRoots";
import type { Claim } from "../turns/turnWrites";

type Of<T extends ServerToRuntimeMessage["type"]> = Extract<
  ServerToRuntimeMessage,
  { type: T }
>;

export interface MirrorOptions {
  folder: string;
  stateFolder: string;
  send: (message: RuntimeToServerMessage) => void;
  fetchFile: (path: string) => Promise<Buffer>;
  uploadFile: (
    path: string,
    bytes: Buffer,
    base: string | null,
  ) => Promise<string>;
  settleMs?: number;
  localState?: boolean;
}

interface Reporter {
  report: (file: FileReport) => void;
  claim: (file: FileReport) => Claim;
}

interface CatchUp {
  done: Promise<void>;
  finish: () => void;
  fail: (error: Error) => void;
  over: boolean;
}

function nextCatchUp(): CatchUp {
  let finish = (): void => undefined;
  let fail: (error: Error) => void = () => undefined;
  const done = new Promise<void>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  done.catch(() => undefined);
  const catchUp: CatchUp = {
    done,
    over: false,
    finish: () => {
      catchUp.over = true;
      finish();
    },
    fail: (error) => {
      catchUp.over = true;
      fail(error);
    },
  };
  return catchUp;
}

const uploadQuietMs = 250;

export class Mirror implements FolderWatcher {
  private watcher: SyncedWatcher | null = null;
  private work: Promise<void> = Promise.resolve();
  private catchUp = nextCatchUp();
  private closed = false;
  private readonly reporters: Reporter[] = [];

  private constructor(
    private readonly options: MirrorOptions,
    private readonly state: MirrorState,
  ) {}

  reportingTo(
    report: Reporter["report"],
    claim: Reporter["claim"] = () => "no",
  ): this {
    this.reporters.push({ report, claim });
    return this;
  }

  private report(file: FileReport): void {
    const last = this.reporters.at(-1);
    if (last === undefined) {
      this.options.send(file);
      return;
    }
    if (file.type === "state.changed") {
      last.report(file);
      return;
    }
    const claims = this.reporters.map((reporter) => ({
      reporter,
      claim: reporter.claim(file),
    }));
    const sure = claims.find(({ claim }) => claim === "sure");
    const maybe = claims.filter(({ claim }) => claim === "maybe");
    const only = maybe.length === 1 ? maybe[0] : undefined;
    (sure ?? only)?.reporter.report(file);
    if (!sure && !only) last.report(file);
  }

  static async open(options: MirrorOptions): Promise<Mirror> {
    await mkdir(options.folder, { recursive: true });
    return new Mirror(options, await MirrorState.load(options.stateFolder));
  }

  get folder(): string {
    return this.options.folder;
  }

  connected(): void {
    if (this.catchUp.over) this.catchUp = nextCatchUp();
    void this.enqueue(async () => {
      if (this.watcher !== null && !this.options.localState) {
        await this.watcher.settled();
        this.watcher.close();
        this.watcher = null;
      }
      this.options.send({
        v: 1,
        type: "mirror.since",
        seq: this.state.seq,
        epoch: this.state.epoch,
      });
    });
  }

  ready(): Promise<void> {
    return this.catchUp.done;
  }

  knownHash(path: string): string | null {
    return (
      this.watcher?.knownHash(path) ?? this.state.record(path)?.hash ?? null
    );
  }

  serverWrote(message: ServerToRuntimeMessage): void {
    if (this.closed) return;
    if (
      this.options.localState &&
      (message.type === "file.update" || message.type === "file.listed") &&
      isStatePath(message.path)
    )
      return;
    if (
      (message.type === "file.update" || message.type === "file.listed") &&
      !serverMayWrite(message.path)
    ) {
      console.error(`Refused ${message.path} from the server`);
      return;
    }
    if (message.type === "file.update") {
      void this.enqueue(() => this.writing(() => this.update(message)));
    } else if (message.type === "file.listed") {
      void this.enqueue(() => this.listed(message));
    } else if (message.type === "mirror.caughtUp") {
      void this.enqueue(() => this.finish(message));
    }
  }

  runtimeWrote(
    path: string,
    content: string,
  ): ReturnType<FolderWatcher["runtimeWrote"]> {
    return (
      this.watcher?.runtimeWrote(path, content) ?? {
        version: this.state.record(path)?.version ?? null,
      }
    );
  }

  writing<T>(write: () => Promise<T>): Promise<T> {
    return this.watcher === null ? write() : this.watcher.writing(write);
  }

  async settled(): Promise<void> {
    await this.work;
    await this.watcher?.settled();
  }

  close(): void {
    this.closed = true;
    this.watcher?.close();
    this.watcher = null;
    void this.state.flush();
  }

  async saved(): Promise<void> {
    await this.work;
    await this.state.flush();
  }

  fetchLarge(path: string): Promise<void> {
    return this.enqueue(async () => {
      const listed = this.state.listed(path);
      if (listed === undefined) throw new Error(`${path} is not on the server`);
      await this.fetch(path);
    });
  }

  private enqueue(work: () => Promise<void>): Promise<void> {
    const result = this.work.then(work);
    this.work = result.catch((error: unknown) => {
      console.error("The mirror could not take a change", error);
    });
    return result;
  }

  private async placeOf(
    path: string,
  ): Promise<{ root: string; parent: string } | null> {
    const parent = await realOf(dirname(join(this.options.folder, path)));
    const root = await realpath(this.options.folder);
    if (parent === null) return null;
    const real = within(root, join(parent, basename(path)));
    return real !== null &&
      !(this.options.localState && isStatePath(real)) &&
      serverMayWrite(real.split(sep).join("/"))
      ? { root, parent }
      : null;
  }

  private async inMirror(path: string): Promise<string | null> {
    const place = await this.placeOf(path);
    return place === null ? null : join(place.parent, basename(path));
  }

  private async target(path: string): Promise<string> {
    const folder = await realpath(this.options.folder);
    await respellChecked(folder, path, (from, to) => {
      this.watcher?.respelled(from, to);
      this.state.respell(from, to);
    });
    const place = await this.placeOf(path);
    if (place === null)
      throw new Error(`${path} is not a file the server may write`);
    await makeCheckedFolders(place.root, place.parent);
    return join(place.parent, basename(path));
  }

  private async remove(path: string): Promise<void> {
    const folder = await realpath(this.options.folder);
    if ((await otherSpelling(folder, path)) !== null) return;
    const real = await this.inMirror(path);
    if (real !== null) await removeCheckedFile(real);
  }

  private async write(path: string, content: string | Buffer): Promise<void> {
    const target = await this.target(path);
    const root = await realpath(this.options.folder);
    const scratch = { root, folder: join(root, stateFolderName, "tmp") };
    await replaceCheckedFile(scratch, target, content);
  }

  private async readHere(path: string): Promise<Buffer | null> {
    const real = await this.inMirror(path);
    return real === null ? null : readCheckedFile(real).catch(() => null);
  }

  private async changedHere(path: string): Promise<boolean> {
    const disk = await readForSync(this.options.folder, path);
    if (disk === null) return false;
    return disk === "folder" || disk.hash !== this.knownHash(path);
  }

  private async keepCopy(path: string): Promise<void> {
    const bytes = await this.readHere(path);
    if (bytes === null) return;
    await this.write(await copyName(this.options.folder, path), bytes);
  }

  private async update(message: Of<"file.update">): Promise<void> {
    const { path, content, version } = message;
    const shared = isStatePath(path);
    if (content !== null) await this.target(path);
    const disk = await readForSync(this.options.folder, path);
    const ours =
      !shared &&
      disk !== null &&
      (disk === "folder" || disk.hash !== this.knownHash(path));
    if (content === null) {
      if (!ours) {
        this.watcher?.serverWrote(message);
        await this.remove(path);
      }
      this.state.forget(path);
      return;
    }
    const hash = hashText(content);
    const same = disk !== null && disk !== "folder" && disk.hash === hash;
    if (!same && ours) {
      if (!isMarkdownName(path) || this.state.record(path) !== undefined) {
        return;
      }
      await this.keepCopy(path);
    }
    if (!same) {
      if (disk === "folder") return;
      const target = await this.target(path);
      const root = await realpath(this.folder);
      const replaced = await replaceCheckedFileIfUnchanged(
        { root, folder: join(root, stateFolderName, "tmp") },
        target,
        content,
        (bytes) =>
          bytes === null ? disk === null : hashText(bytes) === disk?.hash,
        () => undefined,
      );
      if (!replaced) return;
    }
    this.watcher?.serverWrote(message);
    await this.state.keep(path, { hash, version }, content);
  }

  private async listed(message: Of<"file.listed">): Promise<void> {
    const { path, size, sha256 } = message;
    const fetching = await this.writing(async () => {
      await this.target(path);
      const disk = await readForSync(this.options.folder, path);
      if (disk !== null && disk !== "folder" && disk.hash === sha256) {
        this.watcher?.serverWrote(message);
        await this.state.keep(path, { hash: sha256, version: null }, null);
        return false;
      }
      if (await this.changedHere(path)) return false;
      if (size <= mirrorFileLimit) return true;
      this.state.list(path, size, sha256);
      return false;
    });
    if (fetching) await this.fetch(path);
  }

  private async fetch(path: string): Promise<void> {
    const bytes = await this.options.fetchFile(path);
    await this.place(path, bytes);
  }

  private async place(path: string, bytes: Buffer): Promise<void> {
    const hash = hashText(bytes);
    await this.writing(async () => {
      this.watcher?.serverWrote({
        v: 1,
        type: "file.listed",
        seq: this.state.seq,
        path,
        size: bytes.length,
        sha256: hash,
      });
      await this.write(path, bytes);
    });
    await this.state.keep(path, { hash, version: null }, null);
  }

  async addFile(path: string, bytes: Buffer): Promise<string> {
    const written = await this.options.uploadFile(path, bytes, null);
    await this.enqueue(() => this.place(written, bytes));
    return written;
  }

  private async finish(message: Of<"mirror.caughtUp">): Promise<void> {
    const catchUp = this.catchUp;
    try {
      await this.settle(new Set(message.paths));
      this.state.caughtUp(message.epoch, message.seq);
      await this.state.flush();
      if (this.closed) return;
      if (this.watcher !== null) {
        catchUp.finish();
        return;
      }
      const watcher = await watchFolder(
        this.options.folder,
        (file) => {
          if (this.options.localState && file.type === "state.changed") {
            if (this.reporters.length > 0) this.report(file);
            return;
          }
          if (this.options.localState && !mirrorReport(file)) return;
          if (file.type === "file.moved" || !canRunCommands(file.path)) {
            this.report(file);
          }
        },
        this.options.settleMs,
        {
          seed: await this.seed(),
          opaque: (path) => {
            if (
              !canRunCommands(path) &&
              !(this.options.localState && isStatePath(path))
            )
              void this.upload(path);
          },
        },
      );
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      if (this.closed) {
        watcher.close();
        return;
      }
      this.watcher = watcher;
      catchUp.finish();
    } catch (error) {
      console.error(
        `The mirror in ${this.options.folder} could not catch up with the server`,
        error,
      );
      catchUp.fail(
        new Explained(
          "This computer's copy of the workspace could not catch up with the server",
        ),
      );
    }
  }

  private async settle(present: ReadonlySet<string>): Promise<void> {
    for (const path of this.state.paths()) {
      if (this.options.localState && isStatePath(path)) {
        this.state.forget(path);
        continue;
      }
      if (present.has(path)) continue;
      const changed = await this.changedHere(path);
      this.state.forget(path);
      if (changed) continue;
      await this.remove(path).catch((error: unknown) => {
        console.error(`Kept ${path}, which could not be deleted`, error);
      });
    }
  }

  private async seed(): Promise<Map<string, KnownFile>> {
    const seed = new Map<string, KnownFile>();
    for (const path of this.state.paths()) {
      const record = this.state.record(path);
      if (record === undefined || isStatePath(path)) continue;
      const text = await this.state.base(path);
      seed.set(path, {
        hash: record.hash,
        version: record.version,
        id: text === null ? null : idOf(path, text),
        text,
      });
    }
    return seed;
  }

  private async upload(path: string): Promise<void> {
    const absolute = join(this.options.folder, path);
    for (;;) {
      const info = await stat(absolute).catch(() => null);
      if (!info?.isFile() || info.size > mirrorFileLimit) return;
      const quietFor = Date.now() - info.mtimeMs;
      if (quietFor >= uploadQuietMs || quietFor < 0) break;
      await sleep(uploadQuietMs - quietFor);
    }
    const bytes = await this.readHere(path);
    if (bytes === null || bytes.length > mirrorFileLimit) return;
    const base = this.state.record(path)?.hash ?? null;
    await this.options.uploadFile(path, bytes, base).catch((error: unknown) => {
      console.error(`Could not upload ${path}`, error);
    });
  }
}
