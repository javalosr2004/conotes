export function workspaceNameKey(name: string): string {
  return name.trim().toLocaleLowerCase();
}

export function freeWorkspaceName(
  name: string,
  taken: Iterable<string>,
): string {
  const keys = new Set([...taken].map(workspaceNameKey));
  const base = name.trim();
  for (let count = 1; ; count += 1) {
    const candidate = count === 1 ? base : `${base} ${String(count)}`;
    if (!keys.has(workspaceNameKey(candidate))) return candidate;
  }
}
