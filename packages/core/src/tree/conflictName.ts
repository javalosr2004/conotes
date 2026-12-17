export function conflictName(path: string, count: number): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot) : "";
  const stem = path.slice(0, path.length - extension.length);
  const label = count === 1 ? "conflict" : `conflict ${String(count)}`;
  return `${stem} (${label})${extension}`;
}
