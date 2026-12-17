import { mkdir, rename } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import { dirname } from "node:path";
import { isMarkdownName } from "@conotes/core";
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
import type { MirrorFeed } from "./mirrorFeed";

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
  constructor(private readonly disk: MirrorDisk) {}

  get feed(): MirrorFeed {
    return this.disk.feed;
  }

  resend(runtimeId: string, path: string): Promise<void> {
    return this.disk.feed.resend(runtimeId, path);
  }

  async materialize(path: string, content: string | Buffer): Promise<void> {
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
    ownerId: string,
    parts: readonly string[],
    request: IncomingMessage,
  ): Promise<void> {
    const path = uploadedPath(parts);
    const refusal = writeRefusal(this.disk.roleAt(ownerId, path), path);
    if (refusal !== null) throw new ApiRefusal("forbidden", refusal);
    await this.materialize(path, await bodyOf(request));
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
