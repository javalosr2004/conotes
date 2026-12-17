const fieldLine = (key: string): RegExp =>
  new RegExp(`^${key}:[ \\t]*(.*?)[ \\t]*(?=\\r?$)`, "m");

function unquote(value: string): string {
  if (/^".*"$/.test(value)) {
    try {
      const parsed: unknown = JSON.parse(value);
      if (typeof parsed === "string") return parsed;
    } catch {
      return value.slice(1, -1);
    }
  }
  if (/^'.*'$/.test(value)) return value.slice(1, -1).replaceAll("''", "'");
  return value;
}

const plainValue =
  /^[\p{L}\p{N}_\p{Extended_Pictographic}\p{Regional_Indicator}](?:[\p{L}\p{N}_\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier} .,()&+'-]|\u200d|\ufe0f|\u20e3|[\u{e0020}-\u{e007f}])*$/u;

function quoteIfNeeded(value: string): string {
  return plainValue.test(value) && !value.endsWith(" ")
    ? value
    : JSON.stringify(value);
}

export function frontmatterField(
  frontmatter: string,
  key: string,
): string | null {
  const match = fieldLine(key).exec(frontmatter);
  return match?.[1] === undefined ? null : unquote(match[1]);
}

export function withFrontmatterField(
  frontmatter: string,
  key: string,
  value: string | null,
  newlineWhenNew = "\n",
): string {
  const newline = frontmatter.includes("\r\n") ? "\r\n" : "\n";
  const line = value === null ? null : `${key}: ${quoteIfNeeded(value)}`;
  const pattern = fieldLine(key);
  if (pattern.test(frontmatter)) {
    if (line !== null) return frontmatter.replace(pattern, () => line);
    const removed = frontmatter.replace(
      new RegExp(`^${key}:.*(?:\\r?\\n)`, "m"),
      "",
    );
    return /^---[ \t]*\r?\n---[ \t]*(?:\r?\n)?$/.test(removed) ? "" : removed;
  }
  if (line === null) return frontmatter;
  if (frontmatter === "") {
    return `---${newlineWhenNew}${line}${newlineWhenNew}---${newlineWhenNew}`;
  }
  const closing = /^---[ \t]*(?:\r?\n|$)/m;
  const body = frontmatter.slice(frontmatter.indexOf("\n") + 1);
  const at =
    frontmatter.length - body.length + (closing.exec(body)?.index ?? 0);
  return `${frontmatter.slice(0, at)}${line}${newline}${frontmatter.slice(at)}`;
}

const leadingFrontmatter =
  /^\ufeff?---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/;

export function frontmatterOf(file: string): string {
  return leadingFrontmatter.exec(file)?.[0] ?? "";
}
