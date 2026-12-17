import { mkdir, readFile, rename, stat } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { dirname } from "node:path";
import { conflictName, isMarkdownName } from "@conotes/core";
import { mirrorFileLimit, workspacePathSchema } from "@conotes/protocol";
import type { Role } from "@conotes/protocol";
import { writeRefusal } from "../agents/agentContext";
import { writeAtomically } from "../disk/files";
import type { WritePause } from "../disk/writePause";
import { ApiRefusal } from "../http/apiMessages";
import { realTarget } from "../disk/realTarget";
import { trashFile } from "../pages/trash";
import { RequestError } from "../workspace/requestError";
import { statePath } from "../workspace/workspaceFolder";
import type { MirrorFeed, MirrorOwner } from "./mirrorFeed";
import { sha256Of } from "./mirrorIndex";

export interface MirrorDisk {
  folder: string;
  pause: WritePause;
  feed: MirrorFeed;
  wrote: (path: string, content: string | null) => void;
  rescan: () => Promise<void>;
  roleAt: (userId: string, path: string) => Role | null;
}

async function fileTarget(folder: string, path: string): Promise<string> {
  const target = await realTarget(folder, path);
  if (target.kind !== "file") {
    throw new RequestError("forbidden", `${path} is not a workspace file`);
  }
  return target.absolute;
}

async function bodyOf(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    if (!Buffer.isBuffer(chunk)) continue;
    size += chunk.length;
    if (size > mirrorFileLimit) {
      throw new ApiRefusal(
        "bad-request",
        "Files over 20 MB stay on their computer",
      );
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

export class MirrorWrites {
  private writing: Promise<unknown> = Promise.resolve();

  constructor(private readonly disk: MirrorDisk) {}

  get feed(): MirrorFeed {
    return this.disk.feed;
  }

  resend(runtimeId: string, path: string): Promise<void> {
    return this.disk.feed.resend(runtimeId, path);
  }

  takeIn(
    runtimeId: string,
    path: string,
    content: string | Buffer,
    base: string | null | undefined,
  ): Promise<string> {
    const result = this.writing.then(async () => {
      const target = await fileTarget(this.disk.folder, path);
      const onDisk = await readFile(target).catch(() => null);
      const kept =
        onDisk === null ||
        base === undefined ||
        [base, sha256Of(content)].includes(sha256Of(onDisk));
      const written = kept ? path : await this.freeConflictName(path);
      await this.materialize(written, content);
      if (!kept) await this.disk.feed.resend(runtimeId, path);
      return written;
    });
    this.writing = result.catch(() => undefined);
    return result;
  }

  private async freeConflictName(path: string): Promise<string> {
    for (let count = 1; ; count += 1) {
      const candidate = conflictName(path, count);
      const target = await fileTarget(this.disk.folder, candidate);
      if ((await stat(target).catch(() => null)) === null) return candidate;
    }
  }

  private async materialize(
    path: string,
    content: string | Buffer,
  ): Promise<void> {
    const target = await fileTarget(this.disk.folder, path);
    await this.disk.pause.during(() =>
      writeAtomically(
        statePath(this.disk.folder, "tmp"),
        target,
        content,
        () => {
          if (typeof content === "string") this.disk.wrote(path, content);
        },
      ),
    );
  }

  async upload(
    mirror: MirrorOwner,
    parts: readonly string[],
    request: IncomingMessage,
  ): Promise<void> {
    const path = uploadedPath(parts);
    const base = baseOf(request);
    const refusal = writeRefusal(this.disk.roleAt(mirror.ownerId, path), path);
    if (refusal !== null) throw new ApiRefusal("forbidden", refusal);
    await this.takeIn(mirror.runtimeId, path, await bodyOf(request), base);
    await this.disk.rescan();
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
      await mkdir(dirname(target), { recursive: true });
      await rename(source, target).catch(() => undefined);
    });
    await this.disk.rescan();
  }
}
