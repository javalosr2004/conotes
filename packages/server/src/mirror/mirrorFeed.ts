import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { ignoreFileNames, stateFolderName } from "@conotes/core";
import type { ServerToRuntimeMessage } from "@conotes/protocol";
import type { MirrorIndex } from "./mirrorIndex";
import { sha256Of, textOf } from "./mirrorIndex";

export interface MirrorOwner {
  runtimeId: string;
  ownerId: string;
}

export interface FeedSource {
  folder: string;
  index: MirrorIndex;
  treeFiles: () => string[];
  mayRead: (ownerId: string, path: string) => boolean;
  mayReadPage: (ownerId: string, pageId: string) => boolean;
  chatsRunOn: (mirror: MirrorOwner) => ReadonlySet<string>;
  versionOf: (path: string, sha256: string) => number | null;
}

export interface MirrorLink {
  send: (message: ServerToRuntimeMessage) => void;
  drained: () => Promise<void>;
}

type AttachedMirror = MirrorOwner & MirrorLink;

const sharedState = ["workspace.json", "order.json"];
const refreshDelayMs = 30;

async function filesIn(root: string, folder: string): Promise<string[]> {
  const entries = await readdir(join(root, folder), {
    withFileTypes: true,
  }).catch(() => []);
  const files: string[] = [];
  for (const entry of entries) {
    const path = `${folder}/${entry.name}`;
    if (entry.isDirectory()) files.push(...(await filesIn(root, path)));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

export class MirrorFeed {
  private readonly mirrors = new Map<string, AttachedMirror>();
  private work: Promise<unknown> = Promise.resolve();
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly source: FeedSource) {}

  get attached(): boolean {
    return this.mirrors.size > 0;
  }

  attach(owner: MirrorOwner, link: MirrorLink): void {
    this.mirrors.set(owner.runtimeId, {
      ...owner,
      send: link.send,
      drained: link.drained,
    });
  }

  detach(runtimeId: string): void {
    this.mirrors.delete(runtimeId);
  }

  since(runtimeId: string, seq: number, epoch: string | null): Promise<void> {
    return this.inOrder(async () => {
      await this.refresh();
      const mirror = this.mirrors.get(runtimeId);
      if (mirror === undefined) return;
      const { index } = this.source;
      const from = epoch === index.epoch && seq <= index.current ? seq : 0;
      for (const [path, file] of [...index.entries()]) {
        if (file.seq > from && this.visible(mirror, path)) {
          await this.sendFile(mirror, path);
        }
      }
      mirror.send({
        v: 1,
        type: "mirror.caughtUp",
        seq: index.current,
        epoch: index.epoch,
        paths: [...index.entries()].flatMap(([path]) =>
          this.visible(mirror, path) ? [path] : [],
        ),
      });
    });
  }

  refreshSoon(): void {
    if (!this.attached || this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.inOrder(async () => {
        for (const path of await this.refresh()) await this.push(path);
      });
    }, refreshDelayMs);
  }

  wrote(path: string, content: string | null, version: number | null): void {
    if (!this.attached) return;
    const file = this.source.index.wrote(path, content);
    for (const mirror of this.mirrors.values()) {
      if (!this.visible(mirror, path)) continue;
      mirror.send({
        v: 1,
        type: "file.update",
        seq: file?.seq ?? this.source.index.current,
        path,
        content,
        version,
      });
    }
  }

  resend(runtimeId: string, path: string): Promise<void> {
    return this.inOrder(async () => {
      await this.refresh();
      const mirror = this.mirrors.get(runtimeId);
      if (mirror === undefined) return;
      if (
        this.source.index.get(path) !== undefined &&
        this.visible(mirror, path)
      ) {
        await this.sendFile(mirror, path);
      } else {
        this.sendRemoved(mirror, path);
      }
    });
  }

  close(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.mirrors.clear();
  }

  private inOrder<T>(work: () => Promise<T>): Promise<T> {
    const result = this.work.then(work);
    this.work = result.catch((error: unknown) => {
      console.error("The mirror feed failed", error);
    });
    return result;
  }

  private async refresh(): Promise<string[]> {
    const state = (await filesIn(this.source.folder, stateFolderName)).filter(
      (path) => this.isSharedState(path),
    );
    return this.source.index.refresh([
      ...this.source.treeFiles(),
      ...ignoreFileNames,
      ...state,
    ]);
  }

  private async push(path: string): Promise<void> {
    for (const mirror of this.mirrors.values()) {
      if (!this.visible(mirror, path)) continue;
      if (this.source.index.get(path) === undefined) {
        this.sendRemoved(mirror, path);
      } else await this.sendFile(mirror, path);
    }
  }

  private sendRemoved(mirror: AttachedMirror, path: string): void {
    mirror.send({
      v: 1,
      type: "file.update",
      seq: this.source.index.current,
      path,
      content: null,
      version: null,
    });
  }

  private async sendFile(mirror: AttachedMirror, path: string): Promise<void> {
    await mirror.drained();
    const listed = this.source.index.get(path);
    if (listed === undefined) return;
    if (!listed.text) {
      mirror.send({
        v: 1,
        type: "file.listed",
        seq: listed.seq,
        path,
        size: listed.size,
        sha256: listed.sha256,
      });
      return;
    }
    const bytes = await readFile(join(this.source.folder, path)).catch(
      () => null,
    );
    const file = this.source.index.get(path);
    if (bytes === null || file === undefined) return;
    if (sha256Of(bytes) !== file.sha256) return;
    const content = textOf(path, bytes);
    if (content === null) return;
    mirror.send({
      v: 1,
      type: "file.update",
      seq: file.seq,
      path,
      content,
      version: this.source.versionOf(path, file.sha256),
    });
  }

  private isSharedState(path: string): boolean {
    const [, top = "", ...rest] = path.split("/");
    if (rest.length === 0) return sharedState.includes(top);
    return ["threads", "jobs", "chats"].includes(top);
  }

  private visible(mirror: AttachedMirror, path: string): boolean {
    const [top = "", folder = "", name = ""] = path.split("/");
    if (top !== stateFolderName) {
      return (
        ignoreFileNames.some((ignore) => ignore === path) ||
        this.source.mayRead(mirror.ownerId, path)
      );
    }
    if (folder === "threads") {
      return this.source.mayReadPage(
        mirror.ownerId,
        name.replace(/\.json$/, ""),
      );
    }
    if (folder === "chats") {
      return this.source.chatsRunOn(mirror).has(name.replace(/\.jsonl$/, ""));
    }
    return true;
  }
}
