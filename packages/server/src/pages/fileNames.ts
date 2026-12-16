// eslint-disable-next-line no-control-regex
const unsafeCharacters = /[/\\:*?"<>|\u0000-\u001f\u007f]/g;
const maxStemLength = 120;

export function safeStem(title: string): string {
  const stem = title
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
    takenNames.has(candidate.toLowerCase()) ||
    takenNames.has(`${candidate}.md`.toLowerCase());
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
  if (!takenNames.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";
  for (let number = 2; ; number += 1) {
    const candidate = `${stem} ${number}${extension}`;
    if (!takenNames.has(candidate.toLowerCase())) return candidate;
  }
}
