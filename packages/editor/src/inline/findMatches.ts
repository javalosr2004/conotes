export const matchesPerText = 50;

export interface Found {
  readonly at: number;
  readonly groups: readonly string[];
}

export interface MatchRequest {
  source: string;
  flags: string;
  texts: readonly string[];
}

export const outsideText = "\ufffc";

export function findMatches({ source, flags, texts }: MatchRequest): Found[][] {
  const pattern = new RegExp(source, flags);
  return texts.map((text) => {
    const found: Found[] = [];
    for (const match of text.matchAll(pattern)) {
      const [whole] = match;
      if (whole === "" || whole.includes(outsideText)) continue;
      found.push({
        at: match.index,
        groups: Array.from(match, (group: string | undefined) => group ?? ""),
      });
      if (found.length >= matchesPerText) break;
    }
    return found;
  });
}
