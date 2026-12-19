const fence = /^ {0,3}(`{3,}|~{3,})/;

export function keptLines(text: string): string {
  const lines = text.split("\n");
  let open: string | null = null;
  return lines
    .map((line, index) => {
      const mark = fence.exec(line)?.[1];
      const inside = open !== null;
      if (open === null) open = mark ?? null;
      else if (mark?.startsWith(open) === true) open = null;
      const next = lines[index + 1] ?? "";
      const plain = !inside && mark === undefined;
      return plain && line.trim() !== "" && next.trim() !== ""
        ? `${line}  `
        : line;
    })
    .join("\n");
}
