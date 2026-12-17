import { objectMark } from "@conotes/core";

export function quoteText(quote: string): string {
  const words = quote.replaceAll(objectMark, " ").replace(/\s+/g, " ").trim();
  return words === "" ? "an embedded block" : `“${words}”`;
}
