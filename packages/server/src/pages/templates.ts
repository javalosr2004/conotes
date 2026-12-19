import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  isMarkdownName,
  isTemplatePath,
  isTimeZone,
  templatesFolder,
  writePage,
} from "@conotes/core";
import { readCheckedFile } from "@conotes/disk";
import type { ClientMessage } from "@conotes/protocol";
import { pageTarget, putFile } from "../disk/realTarget";
import { frontmatterOf, withFrontmatterField } from "../workspace/frontmatter";
import { readOrder, writeOrder } from "../workspace/order";
import { RequestError } from "../workspace/requestError";
import { childrenFolder, pageFilePath } from "../workspace/scanTree";
import type { TreeItem } from "../workspace/scanTree";
import { relinkedCopy } from "./links";
import type { PathMove } from "./links";
import { folderOf, itemAt, pathMove, writeNewPage } from "./pageOperations";
import type { OperationsContext } from "./pageOperations";

export type FromTemplate = Extract<
  ClientMessage,
  { type: "page.fromTemplate" }
>;
export type SaveAsTemplate = Extract<
  ClientMessage,
  { type: "page.saveAsTemplate" }
>;

export function todayIn(timeZone: string | null, now = new Date()): string {
  const zone = timeZone !== null && isTimeZone(timeZone) ? timeZone : null;
  const parts = new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    ...(zone === null ? {} : { timeZone: zone }),
  }).formatToParts(now);
  const part = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((each) => each.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

type Fill = (text: string, title: string) => string;

function copyable(context: OperationsContext, path: string): TreeItem {
  const item = itemAt(context.tree(), path);
  if (item.entry.kind !== "page" || item.entry.id === null) {
    throw new RequestError("bad-message", "Only a page can be copied");
  }
  return item;
}

async function pageText(
  context: OperationsContext,
  { entry }: TreeItem,
): Promise<string> {
  if (entry.id === null) return "";
  return context.pages.withPage(entry.id, (page) =>
    Promise.resolve(writePage(page.source, page.doc)),
  );
}

async function copyInside(
  context: OperationsContext,
  item: TreeItem,
  copied: PathMove,
  fill: Fill,
): Promise<void> {
  const { path, title } = item.entry;
  const to = copied(path);
  if (to === null) return;
  if (isMarkdownName(path)) {
    const text = fill(
      relinkedCopy(await pageText(context, item), path, to, copied),
      title,
    );
    const head = frontmatterOf(text);
    const copy =
      withFrontmatterField(head, "id", randomUUID()) + text.slice(head.length);
    await putFile(await pageTarget(context.root, to), copy, () => {
      context.wrote(to, copy);
    });
  } else if (item.entry.kind === "page") {
    await mkdir(join(context.root, to), { recursive: true });
  } else {
    const source = await pageTarget(context.root, path);
    const bytes = await readCheckedFile(source.absolute);
    await putFile(await pageTarget(context.root, to), bytes);
  }
}

async function copyOrder(
  context: OperationsContext,
  copied: PathMove,
): Promise<void> {
  const order = await readOrder(context.state.folder);
  const added = Object.entries(order).flatMap(([folder, names]) => {
    const to = copied(folder);
    return to === null ? [] : [[to, names] as const];
  });
  if (added.length === 0) return;
  await writeOrder(context.state, { ...order, ...Object.fromEntries(added) });
}

async function copyPage(
  context: OperationsContext,
  item: TreeItem,
  to: { pageId: string; folder: string; title: string },
  fill: Fill,
): Promise<void> {
  const from = pageFilePath(item.entry.path);
  const below = `${childrenFolder(from)}/`;
  const inside = context
    .tree()
    .items.filter(({ entry }) => entry.path.startsWith(below));
  const text = await pageText(context, item);
  const file = await writeNewPage(
    context,
    to.pageId,
    to.folder,
    to.title,
    (path) =>
      fill(relinkedCopy(text, from, path, pathMove(from, path)), to.title),
  );
  if (inside.length === 0) return;
  const copied = pathMove(from, file);
  for (const child of inside) await copyInside(context, child, copied, fill);
  await copyOrder(context, copied);
  await context.rescan();
}

function filled(text: string, title: string, date: string): string {
  const head = frontmatterOf(text);
  const body = text
    .slice(head.length)
    .replaceAll("{{date}}", () => date)
    .replaceAll("{{title}}", () => title);
  return head + body;
}

export async function createFromTemplate(
  context: OperationsContext,
  userId: string,
  request: FromTemplate,
): Promise<void> {
  context.access.check(userId, request);
  if (!isTemplatePath(request.template)) {
    throw new RequestError(
      "bad-message",
      `Templates are the pages in ${templatesFolder}`,
    );
  }
  const template = copyable(context, request.template);
  const date = todayIn(request.timeZone);
  await copyPage(
    context,
    template,
    {
      pageId: request.pageId,
      folder: folderOf(context.tree(), request.parent),
      title: request.title ?? template.entry.title,
    },
    (text, title) => filled(text, title, date),
  );
}

export async function saveAsTemplate(
  context: OperationsContext,
  userId: string,
  request: SaveAsTemplate,
): Promise<void> {
  context.access.check(userId, request);
  const page = copyable(context, request.path);
  await copyPage(
    context,
    page,
    {
      pageId: request.pageId,
      folder: templatesFolder,
      title: page.entry.title,
    },
    (text) => text,
  );
}
