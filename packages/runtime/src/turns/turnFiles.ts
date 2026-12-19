import { dirname, join } from "node:path";
import { isMarkdownName, stateFolderName } from "@conotes/core";
import {
  makeCheckedFolders,
  readCheckedText,
  replaceCheckedFileIfUnchanged,
  writeCheckedFile,
} from "@conotes/disk";
import { Explained } from "../sentErrors";
import { hashText } from "../watch/folderState";
import type { Found } from "./pathRoots";
import type { TurnContext } from "./turnRun";
import type { FolderWatcher } from "../watch/watchFolder";

export function watchedFiles(
  watcher: FolderWatcher | null,
  mirrored: boolean,
): Pick<
  TurnContext,
  "mirrorHash" | "runtimeWrote" | "writing" | "addFile" | "settled"
> {
  return {
    mirrorHash:
      mirrored && watcher ? (path) => watcher.knownHash(path) : undefined,
    runtimeWrote: (path, content) =>
      watcher?.runtimeWrote(path, content) ?? { version: null },
    writing: (write) => (watcher === null ? write() : watcher.writing(write)),
    settled: () => watcher?.settled() ?? Promise.resolve(),
    addFile: (path, bytes) =>
      watcher?.addFile(path, bytes) ??
      Promise.reject(new Explained("The workspace folder is not open")),
  };
}

export class TurnFiles {
  private readonly reads = new Map<string, string>();

  async read(file: Found, context: TurnContext): Promise<string> {
    const text = await readCheckedText(file.real);
    if (context.mirrorHash && !file.place && isMarkdownName(file.rel))
      this.reads.set(file.real, text);
    return text;
  }

  async write(
    file: Found,
    content: string,
    context: TurnContext,
  ): Promise<ReturnType<TurnContext["runtimeWrote"]>> {
    const { real, realRoot: root, rel } = file;
    await makeCheckedFolders(root, dirname(real));
    return context.writing(async () => {
      if (context.mirrorHash && isMarkdownName(rel)) {
        const expected = context.mirrorHash(rel);
        const replaced = await replaceCheckedFileIfUnchanged(
          { root, folder: join(root, stateFolderName, "tmp") },
          real,
          content,
          (bytes) => (bytes === null ? null : hashText(bytes)) === expected,
          () => undefined,
        );
        if (!replaced)
          throw new Error(
            "The page changed on disk. Read it again before writing.",
          );
      } else await writeCheckedFile(real, content);
      const known = context.runtimeWrote(rel, content);
      const before = this.reads.get(real);
      this.reads.delete(real);
      return before === undefined
        ? known
        : { version: known.version, before, baseSha256: hashText(before) };
    });
  }
}
