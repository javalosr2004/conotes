const markdownExtension = /\.md$/i;

export function isMarkdownName(name: string): boolean {
  return markdownExtension.test(name);
}

export function withoutMarkdownExtension(name: string): string {
  return name.replace(markdownExtension, "");
}
