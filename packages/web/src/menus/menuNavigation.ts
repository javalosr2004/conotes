export type MenuKey = "ArrowDown" | "ArrowUp" | "Home" | "End";

export function isMenuKey(key: string): key is MenuKey {
  return (
    key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End"
  );
}

export function firstEnabled(disabled: readonly boolean[]): number {
  return disabled.indexOf(false);
}

export function stepIndex(
  disabled: readonly boolean[],
  from: number,
  key: MenuKey,
): number {
  const count = disabled.length;
  if (count === 0 || !disabled.includes(false)) return -1;
  if (key === "Home") return firstEnabled(disabled);
  if (key === "End") return disabled.lastIndexOf(false);
  const direction = key === "ArrowDown" ? 1 : -1;
  let index = from === -1 && direction === -1 ? count : from;
  for (let tries = 0; tries < count; tries += 1) {
    index = (index + direction + count) % count;
    if (disabled[index] === false) return index;
  }
  return from;
}
