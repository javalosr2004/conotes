const sections = [
  (n: number) => `## Section ${String(n)}`,
  (n: number) =>
    `Plans for week ${String(n)} include **careful** work on the *editor*, a [roadmap](Roadmap.md) and \`code\`.`,
  (n: number) =>
    `- [ ] Task ${String(n)}\n- [x] Done ${String(n)}\n  - nested note`,
  (n: number) => `> [!NOTE]\n> Reminder number ${String(n)} with ~~old~~ text.`,
  (n: number) =>
    `| Item | Value |\n| :-- | --: |\n| row ${String(n)} | ${String(n * 3)} |`,
  (n: number) => "```ts\nconst value = " + String(n) + ";\n```",
  (n: number) =>
    `<details>\n<summary>More ${String(n)}</summary>\n\nHidden text.\n\n</details>`,
  (n: number) => `1. First ${String(n)}\n2. Second`,
];

export function samplePage(blocks: number): string {
  const out: string[] = [];
  for (let index = 0; index < blocks; index += 1) {
    const section = sections[index % sections.length];
    if (section !== undefined) out.push(section(index));
  }
  return `${out.join("\n\n")}\n`;
}
