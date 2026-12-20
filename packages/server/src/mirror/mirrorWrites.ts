import { stat } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { dirname, posix } from "node:path";
import { canEditAs, conflictName, isMarkdownName } from "@conotes/core";
import {
  makeCheckedFolders,
  moveCheckedFile,
  readCheckedFile,
} from "@conotes/disk";
import { mirrorFileLimit, workspacePathSchema } from "@conotes/protocol";
import type { Role } from "@conotes/protocol";
import { writeRefusal } from "../agents/agentContext";
import type { WritePause } from "../disk/writePause";
import { ApiRefusal } from "../http/apiMessages";
import { putFile, realTarget } from "../disk/realTarget";
import type { FileTarget } from "../disk/realTarget";
import { trashFile } from "../pages/trash";
import { RequestError } from "../workspace/requestError";
import type { MirrorFeed, MirrorOwner } from "./mirrorFeed";
import { sha256Of } from "./mirrorIndex";

export interface MirrorDisk {
  folder: string;
  pause: WritePause;
  feed: MirrorFeed;
  wrote: (path: string, content: string | null) => void;
  rescan: () => Promise<void>;
}

async function fileTarget(folder: string, path: string): Promise<FileTarget> {
  const target = await realTarget(folder, path);
  if (target.kind !== "file") {
    throw new RequestError("forbidden", `${path} is not a workspace file`);
  }
  return target;
}

async function bodyOf(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    if (!Buffer.isBuffer(chunk)) continue;
    size += chunk.length;
    if (size > mirrorFileLimit) {
      throw new ApiRefusal("bad-request", "Files can be at most 20 MB");
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function baseOf(request: IncomingMessage): string | null {
  const header = request.headers["x-conotes-base"];
  if (header === undefined) return null;
  if (typeof header !== "string" || !/^[0-9a-f]{64}$/.test(header)) {
    throw new ApiRefusal("bad-request", "That is not a base hash");
  }
  return header;
}

function uploadedPath(parts: readonly string[]): string {
  let path: string;
  try {
    path = parts.map((part) => decodeURIComponent(part)).join("/");
  } catch {
    throw new ApiRefusal("bad-request", "That is not a file path");
  }
  if (!workspacePathSchema.safeParse(path).success) {
    throw new ApiRefusal("bad-request", "That is not a file path");
  }
  if (isMarkdownName(path)) {
    throw new ApiRefusal("bad-request", "Pages sync over the live link");
  }
  return path;
}

function numberedName(path: string, count: number): string {
  if (count === 1) return path;
  const { dir, name, ext } = posix.parse(path);
  return posix.join(dir, `${name} ${String(count)}${ext}`);
}

export class MirrorWrites {
  private writing: Promise<unknown> = Promise.resolve();

  constructor(private readonly disk: MirrorDisk) {}

  get feed(): MirrorFeed {
    return this.disk.feed;
  }

  resend(mirror: MirrorOwner, path: string): Promise<void> {
    return this.disk.feed.resend(mirror, path);
  }

  takeIn(
    mirror: MirrorOwner,
    path: string,
    content: string | Buffer,
    base: string | null | undefined,
  ): Promise<string> {
    const result = this.writing.then(async () => {
      const target = await fileTarget(this.disk.folder, path);
      const onDisk = await readCheckedFile(target.absolute).catch(() => null);
      const kept =
        onDisk === null ||
        base === undefined ||
        [base, sha256Of(content)].includes(sha256Of(onDisk));
      const written = kept ? path : await this.freeName(path, conflictName);
      await this.materialize(written, content);
      if (!kept) await this.disk.feed.resend(mirror, path);
      return written;
    });
    this.writing = result.catch(() => undefined);
    return result;
  }

  private async freeName(
    path: string,
    nameFor: (path: string, count: number) => string,
  ): Promise<string> {
    for (let count = 1; ; count += 1) {
      const candidate = nameFor(path, count);
      const target = await fileTarget(this.disk.folder, candidate);
      const taken = await stat(target.absolute).catch(() => null);
      if (taken === null) return candidate;
    }
  }

  async add(
    path: string,
    request: IncomingMessage,
    roleAt: (path: string) => Role | null,
  ): Promise<string> {
    if (!canEditAs(roleAt(path))) {
      throw new ApiRefusal("forbidden", "You can only read here");
    }
    if (isMarkdownName(path)) {
      throw new ApiRefusal("bad-request", "Markdown files are added as pages");
    }
    const content = await bodyOf(request);
    const result = this.writing.then(async () => {
      const free = await this.freeName(path, numberedName);
      await this.materialize(free, content);
      return free;
    });
    this.writing = result.catch(() => undefined);
    const added = await result;
    await this.disk.rescan();
    return added;
  }

  private async materialize(
    path: string,
    content: string | Buffer,
  ): Promise<void> {
    const target = await fileTarget(this.disk.folder, path);
    await this.disk.pause.during(() =>
      putFile(target, content, () => {
        if (typeof content === "string") this.disk.wrote(path, content);
      }),
    );
  }

  async upload(
    mirror: MirrorOwner,
    parts: readonly string[],
    request: IncomingMessage,
    roleAt: (path: string) => Role | null,
  ): Promise<string> {
    const path = uploadedPath(parts);
    const base = baseOf(request);
    const refusal = writeRefusal(roleAt(path), path);
    if (refusal !== null) throw new ApiRefusal("forbidden", refusal);
    const body = await bodyOf(request);
    const written = await this.takeIn(mirror, path, body, base);
    await this.disk.rescan();
    return written;
  }

  async remove(path: string): Promise<void> {
    const target = await fileTarget(this.disk.folder, path);
    await this.disk.pause.during(() =>
      trashFile(this.disk.folder, path, target),
    );
    this.disk.wrote(path, null);
    await this.disk.rescan();
  }

  async move(from: string, to: string): Promise<void> {
    const source = await fileTarget(this.disk.folder, from);
    const target = await fileTarget(this.disk.folder, to);
    await this.disk.pause.during(async () => {
      await makeCheckedFolders(target.root, dirname(target.absolute));
      await moveCheckedFile(source.absolute, target.absolute).catch(
        () => undefined,
      );
    });
    await this.disk.rescan();
  }
}
