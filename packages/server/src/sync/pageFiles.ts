import { basename, dirname } from "node:path";
import { mergeDoc, readPage, writePage } from "@conotes/core";
import { inCheckedFolder, makeCheckedFolders } from "@conotes/disk";
import type { ServerMessage } from "@conotes/protocol";
import type { Node } from "prosemirror-model";
import { replaceUnchanged, sha256 } from "../disk/files";
import { pageTarget, putFile, readTarget } from "../disk/realTarget";
import type { FileTarget } from "../disk/realTarget";
import type { StateFiles } from "../disk/stateFiles";
import { withFrontmatterField } from "../workspace/frontmatter";
import { frontmatterPageId } from "../workspace/pageIds";
import { statePath } from "../workspace/workspaceFolder";
import { LivePage, parseSteps } from "./livePage";
import type { Author, Conflict, StepsBatch } from "./livePage";
import { PageLog } from "./pageLog";
import type { WrittenStore } from "./writtenStore";

export interface PageFilesContext {
  folder: string;
  state: StateFiles;
  written: WrittenStore;
  wrote: (path: string, content: string, version: number) => void;
}

export const serverUserId = "conotes";
export const serverAuthor: Author = {
  clientId: serverUserId,
  userId: serverUserId,
};

export function diskAuthor(userId: string): Author {
  return { clientId: "disk", userId };
}

function replayLog(
  base: Node,
  lines: { version: number; steps: Parameters<typeof parseSteps>[0] }[],
): { doc: Node; version: number } {
  let doc = base;
  let version = lines[0]?.version ?? 0;
  for (const line of lines) {
    if (line.version !== version) break;
    let next: Node | null = doc;
    for (const step of parseSteps(line.steps)) {
      next = next === null ? null : step.apply(next).doc;
    }
    if (next === null) break;
    doc = next;
    version += line.steps.length;
  }
  return { doc, version };
}

export async function loadPage(
  context: PageFilesContext,
  id: string,
  path: string,
): Promise<LivePage> {
  const log = new PageLog(context.state, id);
  const disk = await readTarget(await pageTarget(context.folder, path));
  const diskHash = disk === null ? null : sha256(disk);
  const logged = await log.read();
  if (logged === null || logged.lines.length === 0) {
    const source = readPage(disk ?? "");
    const written = context.written.get(id);
    const changed = written !== undefined && written.hash !== diskHash;
    const page = new LivePage(id, path, log, {
      doc: source.markdown.doc,
      version: (written?.version ?? 0) + (changed ? 1 : 0),
      source,
      disk: { hash: diskHash, doc: source.markdown.doc },
      logBase: disk ?? "",
    });
    if (written !== undefined && !changed)
      page.writtenVersion = written.version;
    page.savedVersion = page.version;
    return page;
  }
  const source = readPage(logged.base);
  const replayed = replayLog(source.markdown.doc, logged.lines);
  const page = new LivePage(id, path, log, {
    ...replayed,
    source,
    disk: { hash: sha256(logged.base), doc: source.markdown.doc },
    logBase: null,
  });
  page.savedVersion = logged.lines[0]?.version ?? page.version;
  if (disk !== null && diskHash !== page.disk.hash) {
    await takeInFile(page, disk, page.disk.doc, diskAuthor(serverUserId));
  }
  return page;
}

function conflictRanges(
  doc: Node,
  conflicts: readonly { from: number; ours: number; theirs: number }[],
): Conflict[] {
  const starts: number[] = [];
  doc.forEach((_block, offset) => starts.push(offset));
  starts.push(doc.content.size);
  const at = (index: number): number => starts[index] ?? doc.content.size;
  return conflicts.map((conflict) => {
    const middle = conflict.from + conflict.ours;
    return {
      ours: { from: at(conflict.from), to: at(middle) },
      theirs: { from: at(middle), to: at(middle + conflict.theirs) },
    };
  });
}

export async function takeInFile(
  page: LivePage,
  content: string,
  base: Node,
  author: Author,
  onDisk = true,
): Promise<StepsBatch | null> {
  const source = readPage(content);
  const merged = mergeDoc(base, page.doc, source.markdown.doc);
  if (onDisk) page.tookIn(source, sha256(content));
  else page.source = source;
  return page.applyDoc(
    merged.doc,
    author,
    conflictRanges(merged.doc, merged.conflicts),
  );
}

export interface SaveOutcome {
  tookIn: StepsBatch | null;
  wrote: boolean;
  unreported: boolean;
}

async function replaceIfUnchanged(
  context: PageFilesContext,
  target: FileTarget,
  content: string,
  replacing: () => void,
  expected: string | null,
): Promise<boolean> {
  const folder = dirname(target.absolute);
  await makeCheckedFolders(target.root, folder);
  return inCheckedFolder(folder, (at) =>
    replaceUnchanged(
      statePath(context.folder, "tmp"),
      at(basename(target.absolute)),
      content,
      expected,
      replacing,
    ),
  );
}

export async function savePage(
  context: PageFilesContext,
  page: LivePage,
  editFrontmatter: ((frontmatter: string) => string) | null = null,
  takeInUnreported = true,
): Promise<SaveOutcome> {
  const target = await pageTarget(context.folder, page.path);
  let tookIn: StepsBatch | null = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const disk = await readTarget(target);
    const diskHash = disk === null ? null : sha256(disk);
    if (disk === null && page.disk.hash !== null)
      return { tookIn, wrote: false, unreported: false };
    if (disk !== null && diskHash !== page.disk.hash) {
      if (!takeInUnreported) return { tookIn, wrote: false, unreported: true };
      tookIn =
        (await takeInFile(
          page,
          disk,
          page.disk.doc,
          diskAuthor(serverUserId),
        )) ?? tookIn;
    }
    const withId = frontmatterWithId(page);
    const frontmatter = editFrontmatter?.(withId) ?? withId;
    const edited =
      editFrontmatter !== null && frontmatter !== page.source.frontmatter;
    if (page.version === page.savedVersion && !edited) {
      return { tookIn, wrote: false, unreported: false };
    }
    const content = writePage({ ...page.source, frontmatter }, page.doc);
    const hash = sha256(content);
    if (hash === diskHash) {
      context.wrote(page.path, content, page.version);
    } else {
      const renamed = await replaceIfUnchanged(
        context,
        target,
        content,
        () => {
          context.wrote(page.path, content, page.version);
        },
        diskHash,
      );
      if (!renamed) continue;
    }
    await recordWrite(context, page, content);
    return { tookIn, wrote: hash !== diskHash, unreported: false };
  }
  throw new Error(`The file ${page.path} keeps changing; save skipped`);
}

function frontmatterWithId(page: LivePage): string {
  return frontmatterPageId(page.source.frontmatter) === page.id
    ? page.source.frontmatter
    : withFrontmatterField(
        page.source.frontmatter,
        "id",
        page.id,
        page.source.markdown.lineEnding,
      );
}

async function recordWrite(
  context: PageFilesContext,
  page: LivePage,
  content: string,
): Promise<void> {
  const hash = sha256(content);
  await context.written.set(page.id, { hash, version: page.version });
  await page.wrote(readPage(content), hash, content);
}

export async function writeBack(
  context: PageFilesContext,
  page: LivePage,
): Promise<void> {
  const content = writePage(
    { ...page.source, frontmatter: frontmatterWithId(page) },
    page.doc,
  );
  await putFile(await pageTarget(context.folder, page.path), content, () => {
    context.wrote(page.path, content, page.version);
  });
  await recordWrite(context, page, content);
}

type DocJson = Extract<ServerMessage, { type: "page.snapshot" }>["doc"];

export function docJson(doc: Node): DocJson {
  const json: unknown = doc.toJSON();
  if (typeof json === "object" && json !== null && !Array.isArray(json)) {
    return { ...json, type: "doc" };
  }
  throw new Error("A document did not serialize to an object");
}
