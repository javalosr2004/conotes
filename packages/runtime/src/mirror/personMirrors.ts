import { chmod, mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type {
  RuntimeToServerMessage,
  ServerToRuntimeMessage,
} from "@conotes/protocol";
import type { FileReport } from "../watch/watchFolder";
import type { Mirror } from "./mirror";

export interface PersonMirrorsOptions {
  root: string;
  stateRoot: string;
  open: (
    userId: string,
    folder: string,
    stateFolder: string,
  ) => Promise<Mirror>;
}

const plainId = /^[\w-]{1,100}$/;

export function withMirror(
  message: RuntimeToServerMessage,
  mirror: string | undefined,
): RuntimeToServerMessage {
  if (mirror === undefined) return message;
  if (
    message.type === "mirror.since" ||
    message.type === "file.changed" ||
    message.type === "file.moved" ||
    message.type === "file.removed"
  ) {
    return { ...message, mirror };
  }
  return message;
}

async function privateFolder(path: string): Promise<void> {
  await mkdir(path, { recursive: true, mode: 0o700 });
  await chmod(path, 0o700);
}

export class PersonMirrors {
  private readonly mirrors = new Map<string, Promise<Mirror>>();
  private report: (userId: string, file: FileReport) => void = () => undefined;

  constructor(private readonly options: PersonMirrorsOptions) {}

  reportingTo(report: (userId: string, file: FileReport) => void): this {
    this.report = report;
    return this;
  }

  open(userId: string): Promise<Mirror> {
    const known = this.mirrors.get(userId);
    if (known !== undefined) return known;
    if (!plainId.test(userId) || userId === "bases") {
      return Promise.reject(new Error(`${userId} is not a person's id`));
    }
    const opening = this.opened(userId);
    this.mirrors.set(userId, opening);
    opening.catch(() => {
      if (this.mirrors.get(userId) === opening) this.mirrors.delete(userId);
    });
    return opening;
  }

  async restore(): Promise<void> {
    const names = await readdir(this.options.root).catch(() => []);
    for (const name of names) await this.open(name).catch(() => undefined);
  }

  connected(): void {
    for (const mirror of this.mirrors.values()) {
      void mirror.then(
        (opened) => {
          opened.connected();
        },
        () => undefined,
      );
    }
  }

  serverWrote(userId: string, message: ServerToRuntimeMessage): void {
    void this.mirrors.get(userId)?.then(
      (mirror) => {
        mirror.serverWrote(message);
      },
      () => undefined,
    );
  }

  async drop(userId: string): Promise<void> {
    const opening = this.mirrors.get(userId);
    if (opening === undefined) return;
    this.mirrors.delete(userId);
    const mirror = await opening.catch(() => null);
    mirror?.close();
    await mirror?.saved();
    await rm(join(this.options.root, userId), { recursive: true, force: true });
    await rm(join(this.options.stateRoot, userId), {
      recursive: true,
      force: true,
    });
  }

  async settled(): Promise<void> {
    for (const mirror of this.mirrors.values()) {
      await (await mirror.catch(() => null))?.settled();
    }
  }

  async close(): Promise<void> {
    for (const opening of [...this.mirrors.values()]) {
      const mirror = await opening.catch(() => null);
      mirror?.close();
      await mirror?.saved();
    }
    this.mirrors.clear();
  }

  private async opened(userId: string): Promise<Mirror> {
    const folder = join(this.options.root, userId);
    const stateFolder = join(this.options.stateRoot, userId);
    await privateFolder(this.options.root);
    await privateFolder(folder);
    await privateFolder(stateFolder);
    const mirror = await this.options.open(userId, folder, stateFolder);
    mirror.reportingTo((file) => {
      this.report(userId, file);
    });
    mirror.connected();
    return mirror;
  }
}
