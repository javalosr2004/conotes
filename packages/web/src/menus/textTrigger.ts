export interface TypedTrigger {
  from: number;
  to: number;
  query: string;
}

export function typedTrigger(
  text: string,
  caret: number,
  char: string,
  onlyAtStart: boolean,
): TypedTrigger | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf(char);
  if (at < 0) return null;
  if (
    onlyAtStart
      ? before.slice(0, at).trim() !== ""
      : /\S/.test(before.charAt(at - 1))
  )
    return null;
  const query = before.slice(at + 1);
  if (/\s/.test(query) || query.length > 40) return null;
  return { from: at, to: caret, query };
}
