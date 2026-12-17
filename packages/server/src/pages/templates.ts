import {
  isTemplatePath,
  isTimeZone,
  templatesFolder,
  writePage,
} from "@conotes/core";
import type { ClientMessage } from "@conotes/protocol";
import { frontmatterOf } from "../workspace/frontmatter";
import { RequestError } from "../workspace/requestError";
import { createPage, itemAt, writeNewPage } from "./pageOperations";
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

async function pageText(
  context: OperationsContext,
  path: string,
): Promise<{ title: string; text: string }> {
  const item = itemAt(context.tree(), path);
  if (item.entry.kind !== "page" || item.entry.id === null) {
    throw new RequestError("bad-message", "Only a page can be copied");
  }
  const text = await context.pages.withPage(item.entry.id, (page) =>
    Promise.resolve(writePage(page.source, page.doc)),
  );
  return { title: item.entry.title, text };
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
  const template = await pageText(context, request.template);
  await createPage(
    context,
    request.pageId,
    request.parent,
    template.title,
    filled(template.text, template.title, todayIn(request.timeZone)),
  );
}

export async function saveAsTemplate(
  context: OperationsContext,
  userId: string,
  request: SaveAsTemplate,
): Promise<void> {
  context.access.check(userId, request);
  const page = await pageText(context, request.path);
  await writeNewPage(
    context,
    request.pageId,
    templatesFolder,
    page.title,
    page.text,
  );
}
