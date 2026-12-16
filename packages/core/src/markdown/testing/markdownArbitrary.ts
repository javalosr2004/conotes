import fc from "fast-check";

const fragments = [
  "word",
  "two words",
  " ",
  "  ",
  "\t",
  "\u00a0",
  "\u3000",
  "\ufeff",
  "\v",
  "\f",
  "é",
  "!",
  "[",
  "]",
  "(",
  ")",
  "\\",
  "&amp;",
  "&#32;",
  "&",
  "*",
  "**",
  "_",
  "__",
  "`",
  "``",
  "~~",
  "<",
  ">",
  "|",
  "#",
  "=",
  ":",
  "1.",
  "2)",
  "<br>",
  "<strong>",
  "</strong>",
  "<em>",
  "</em>",
  "<kbd>",
  "<div>",
  "</div>",
  "<!-- c -->",
  "[link](https://example.com)",
  "[Plan](Roadmap.md)",
  "[draw](a.svg)",
  "![img](x.png)",
  "[a][ref]",
  "<https://example.com>",
  "[ ]",
  "[x]",
  "[!NOTE]",
  "[!TIP]",
];

const lineStarts = [
  "",
  "",
  "",
  "# ",
  "## ",
  "###### ",
  "- ",
  "* ",
  "+ ",
  "1. ",
  "3) ",
  "> ",
  "> > ",
  "    ",
  "  ",
  "\u00a0",
  "\u3000 ",
  "\ufeff",
  "\v",
  "\f",
  "- [ ] ",
  "- [x] ",
  "> [!NOTE]",
  "> [!WARNING]",
  "| ",
  "---",
  "***",
  "===",
  "```",
  "~~~",
  "```js",
  "```svg",
  "```chart",
  "<details>",
  "<summary>Title</summary>",
  "</details>",
  "[ref]: https://x.com",
];

const specialLines = [
  "<details>\n<summary>More</summary>\n\nInside\n\n</details>",
  "| a | b |\n| :-- | --: |\n| 1 | 2 |",
  '```chart\n{"type":"bar","title":"t","unit":"","data":[{"label":"a","value":1}]}\n```',
  '```svg\n<svg viewBox="0 0 1 1"></svg>\n```',
  "foo\\\nbar\n===",
  "---\nid: 4\n---",
];

const line = fc.oneof(
  {
    weight: 8,
    arbitrary: fc
      .tuple(
        fc.constantFrom(...lineStarts),
        fc.array(fc.constantFrom(...fragments), { maxLength: 5 }),
      )
      .map(([start, rest]) => start + rest.join("")),
  },
  { weight: 1, arbitrary: fc.constantFrom(...specialLines) },
);

const lineBreak = fc.constantFrom(
  "\n",
  "\n",
  "\n",
  "\n\n",
  "\r\n",
  "\r",
  "\n\n\n",
);

export const markdownArbitrary: fc.Arbitrary<string> = fc
  .tuple(fc.array(fc.tuple(line, lineBreak), { maxLength: 8 }), fc.boolean())
  .map(([lines, endWithBreak]) => {
    const text = lines.map(([content, end]) => content + end).join("");
    return endWithBreak ? text : text.replace(/(\r\n|\r|\n)+$/, "");
  });
