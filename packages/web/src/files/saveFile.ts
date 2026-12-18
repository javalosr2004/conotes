import { withoutMarkdownExtension } from "@conotes/core";
import { z } from "zod";
import { sendFile } from "../accounts/accountApi";
import { workspaceFileUrl } from "./fileUrl";

const savedSchema = z.object({ path: z.string() });
const longestName = 120;

export function fileName(given: string): string {
  const clean = given
    .normalize("NFC")
    .replace(/[\p{Cc}\\/:*?"<>|#%]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "");
  const dot = clean.lastIndexOf(".");
  const stem = dot > 0 ? clean.slice(0, dot) : clean;
  const extension = dot > 0 ? clean.slice(dot) : "";
  return (stem.slice(0, longestName).trim() || "file") + extension;
}

export function fileHref(fromPage: string, path: string): string {
  const from = fromPage.split("/").slice(0, -1);
  const to = path.split("/");
  let shared = 0;
  while (
    shared < from.length &&
    shared < to.length - 1 &&
    from[shared] === to[shared]
  ) {
    shared += 1;
  }
  return [
    ...from.slice(shared).map(() => ".."),
    ...to
      .slice(shared)
      .map((part) =>
        encodeURI(part).replace(
          /[()?#]/g,
          (mark) => `%${mark.charCodeAt(0).toString(16)}`,
        ),
      ),
  ].join("/");
}

export async function saveFile(
  filesRoot: string,
  page: string,
  name: string,
  data: Blob,
): Promise<string> {
  const path = `${withoutMarkdownExtension(page)}/${fileName(name)}`;
  const answer = await sendFile(
    workspaceFileUrl(filesRoot, path),
    data,
    savedSchema,
  );
  if (!answer.ok) throw new Error(answer.error.message);
  return answer.value.path;
}
