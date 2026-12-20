export function quotedText(text: string): string {
  return JSON.stringify(text.replace(/[\s\p{Cc}]+/gu, " ").trim());
}
