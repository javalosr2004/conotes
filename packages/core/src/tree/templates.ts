import { isInstructionsPath } from "./instructions";
import { isMarkdownName } from "./markdownName";

export const templatesFolder = "Templates";

export function isTemplatePath(path: string): boolean {
  return path.startsWith(`${templatesFolder}/`);
}

export function isTemplate(
  path: string,
  isPage: (path: string) => boolean,
): boolean {
  if (!isTemplatePath(path) || !isMarkdownName(path)) return false;
  if (isInstructionsPath(path)) return false;
  const folders = path.split("/").slice(0, -1);
  return folders.every(
    (_name, at) =>
      at === 0 || !isPage(`${folders.slice(0, at + 1).join("/")}.md`),
  );
}
