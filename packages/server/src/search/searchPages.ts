import type { ServerMessage } from "@conotes/protocol";

export type SearchResult = Extract<
  ServerMessage,
  { type: "search.results" }
>["results"][number];

export interface SearchablePage {
  path: string;
  pageId: string;
  title: string;
  text: string;
}

const maxResults = 20;
const snippetRadius = 60;

function snippet(text: string, at: number, length: number): string {
  const start = Math.max(0, at - snippetRadius);
  const end = Math.min(text.length, at + length + snippetRadius);
  const body = text.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > 0 ? "…" : ""}${body}${end < text.length ? "…" : ""}`;
}

export function searchPages(
  pages: readonly SearchablePage[],
  query: string,
): SearchResult[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const scored: { result: SearchResult; score: number }[] = [];
  for (const page of pages) {
    const title = page.title.toLowerCase();
    const text = page.text.toLowerCase();
    if (!words.every((word) => title.includes(word) || text.includes(word))) {
      continue;
    }
    const inTitle = words.filter((word) => title.includes(word)).length;
    const first = words[0] ?? "";
    const at = text.indexOf(first);
    scored.push({
      score: inTitle * 1000 - (at === -1 ? 999 : Math.min(at, 999)),
      result: {
        path: page.path,
        pageId: page.pageId,
        title: page.title,
        snippet: at === -1 ? "" : snippet(page.text, at, first.length),
      },
    });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, maxResults)
    .map(({ result }) => result);
}
