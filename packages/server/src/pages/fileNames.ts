import { appDataPath } from "@conotes/protocol";

// eslint-disable-next-line no-control-regex
const unsafeCharacters = /[/\\:*?"<>|\u0000-\u001f\u007f]/g;
const maxStemLength = 120;

export function nameKey(name: string): string {
  return name.normalize("NFC").toLowerCase();
}

export function safeStem(title: string): string {
  const stem = title
    .normalize("NFC")
    .replace(unsafeCharacters, "-")
    .replace(/^[\s.]+/, "")
    .replace(/[\s.]+$/, "")
    .slice(0, maxStemLength)
    .trimEnd();
  return stem === "" ? "Untitled" : stem;
}

export function freeStem(
  title: string,
  takenNames: ReadonlySet<string>,
): string {
  const stem = safeStem(title);
  const taken = (candidate: string): boolean =>
    takenNames.has(nameKey(candidate)) ||
    takenNames.has(nameKey(`${candidate}.md`));
  if (!taken(stem)) return stem;
  for (let number = 2; ; number += 1) {
    const candidate = `${stem} ${number}`;
    if (!taken(candidate)) return candidate;
  }
}

export function freeFileName(
  name: string,
  takenNames: ReadonlySet<string>,
): string {
  const free = (candidate: string) =>
    !takenNames.has(nameKey(candidate)) &&
    !takenNames.has(nameKey(appDataPath(candidate)));
  if (free(name)) return name;
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";
  for (let number = 2; ; number += 1) {
    const candidate = `${stem} ${number}${extension}`;
    if (free(candidate)) return candidate;
  }
}
