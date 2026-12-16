const tagPattern = /<(\/?)([A-Za-z][\w:.-]*)(?:\s[^<>]*?)?(\/?)>/g;

function cutToLastTag(text: string): string {
  const open = text.lastIndexOf("<");
  return open > text.lastIndexOf(">") ? text.slice(0, open) : text;
}

export function repairPartialSvg(text: string): string | null {
  const start = text.search(/<svg[\s>]/i);
  if (start === -1) return null;
  const body = cutToLastTag(text.slice(start));
  const stack: string[] = [];
  for (const match of body.matchAll(tagPattern)) {
    const [, closing, name = "", selfClosing] = match;
    if (selfClosing === "/") continue;
    if (closing === "/") {
      const at = stack.lastIndexOf(name);
      if (at !== -1) stack.length = at;
    } else {
      stack.push(name);
    }
  }
  if (stack[0]?.toLowerCase() !== "svg" && !/<\/svg>/i.test(body)) return null;
  const closers = stack.toReversed().map((name) => `</${name}>`);
  return body + closers.join("");
}
