import fc from "fast-check";
import type { Mark, Node } from "prosemirror-model";
import { calloutKinds, schema } from "../../schema/schema";

const textChars = [
  ..."abcxyz ABC 019".split(" "),
  ..."! \" # $ % & ' ( ) * + , - . / : ; < = > ? @ [ \\ ] ^ _ ` { | } ~".split(
    " ",
  ),
  " ",
  "\t",
  "\n",
  " ",
  "é",
];

const hrefs = [
  "https://example.com/a",
  "Roadmap.md",
  "notes/Q1%20plan.md",
  "chart.svg",
  "report.html",
  "a b.md",
  "",
  "x(y).md",
  "mention:person/local",
  "mention:agent/claude",
  "mention:agent/claude#k3f9a2c1d0e4",
  "mention:person/a%40b.c#x_1-y",
  "mention:person/a%40b.c",
];

const inlineHtml = ["<kbd>", "</kbd>", "<sup>", "</sup>"];
const rawBlocks = ["<div>\nhi\n</div>", "<!-- note -->"];

function nodeType(name: string): NonNullable<(typeof schema.nodes)[string]> {
  const type = schema.nodes[name];
  if (type === undefined) throw new Error(name);
  return type;
}

function markType(name: string): NonNullable<(typeof schema.marks)[string]> {
  const type = schema.marks[name];
  if (type === undefined) throw new Error(name);
  return type;
}

const textArbitrary = fc
  .array(fc.constantFrom(...textChars), { minLength: 1, maxLength: 8 })
  .map((chars) => chars.join(""));

const marksArbitrary: fc.Arbitrary<Mark[]> = fc
  .record({
    link: fc.option(
      fc.record({
        href: fc.constantFrom(...hrefs),
        title: fc.option(fc.constantFrom("Title", 'with "quotes"'), {
          nil: null,
        }),
      }),
      { nil: null },
    ),
    strong: fc.boolean(),
    em: fc.boolean(),
    strike: fc.boolean(),
    code: fc.boolean(),
  })
  .map((choice) => {
    const marks: Mark[] = [];
    if (choice.link !== null) marks.push(markType("link").create(choice.link));
    for (const name of ["strong", "em", "strike", "code"] as const) {
      if (choice[name]) marks.push(markType(name).create());
    }
    return marks;
  });

const inlineItem: fc.Arbitrary<Node> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc
      .tuple(textArbitrary, marksArbitrary)
      .map(([text, marks]) => schema.text(text, marks)),
  },
  {
    weight: 1,
    arbitrary: fc
      .record({
        src: fc.constantFrom(...hrefs),
        alt: fc.constantFrom("", "a [b]", "*x*"),
        marks: marksArbitrary,
      })
      .map(({ src, alt, marks }) =>
        nodeType("image").create({ src, alt }, null, marks),
      ),
  },
  {
    weight: 1,
    arbitrary: fc.constant(null).map(() => nodeType("hard_break").create()),
  },
  {
    weight: 1,
    arbitrary: fc
      .tuple(fc.constantFrom(...inlineHtml), marksArbitrary)
      .map(([html, marks]) =>
        nodeType("inline_html").create({ html }, null, marks),
      ),
  },
);

const inlineContent = fc
  .array(inlineItem, { maxLength: 6 })
  .filter(
    (items) =>
      items.find((item) => !item.isText || item.text?.trim() !== "")?.type
        .name !== "inline_html",
  );

const plainText = fc
  .array(fc.constantFrom(...textChars), { maxLength: 12 })
  .map((chars) => chars.join(""));

const textNodes = (text: string): Node[] =>
  text === "" ? [] : [schema.text(text)];

const chartSpec = fc.record({
  type: fc.constantFrom("bar", "line"),
  title: plainText,
  unit: fc.constantFrom("", "%", "$"),
  data: fc.array(
    fc.record({
      label: plainText,
      value: fc.double({ noNaN: true, noDefaultInfinity: true }),
    }),
    { maxLength: 3 },
  ),
});

const tableArbitrary = fc
  .record({
    width: fc.integer({ min: 1, max: 3 }),
    rows: fc.array(fc.array(inlineContent, { minLength: 1, maxLength: 3 }), {
      minLength: 1,
      maxLength: 3,
    }),
    aligns: fc.array(fc.constantFrom(null, "left", "right", "center"), {
      minLength: 3,
      maxLength: 3,
    }),
  })
  .map(({ rows, aligns }) =>
    nodeType("table").create(
      null,
      rows.map((cells, rowIndex) =>
        nodeType("table_row").create(
          null,
          cells.map((content, column) =>
            nodeType(rowIndex === 0 ? "table_header" : "table_cell").create(
              { align: aligns[column] ?? null },
              content,
            ),
          ),
        ),
      ),
    ),
  );

const leafBlock: fc.Arbitrary<Node> = fc.oneof(
  {
    weight: 5,
    arbitrary: inlineContent.map((content) =>
      nodeType("paragraph").create(null, content),
    ),
  },
  {
    weight: 2,
    arbitrary: fc
      .tuple(fc.integer({ min: 1, max: 6 }), inlineContent)
      .map(([level, content]) =>
        nodeType("heading").create({ level }, content),
      ),
  },
  {
    weight: 1,
    arbitrary: fc
      .tuple(
        fc.constantFrom("", "js", "chart", "svg", "py title", "a`b"),
        plainText,
      )
      .map(([language, text]) =>
        nodeType("code_block").create({ language }, textNodes(text)),
      ),
  },
  {
    weight: 1,
    arbitrary: fc
      .constant(null)
      .map(() => nodeType("horizontal_rule").create()),
  },
  {
    weight: 1,
    arbitrary: chartSpec.map((spec) => nodeType("chart").create({ spec })),
  },
  {
    weight: 1,
    arbitrary: plainText.map((text) =>
      nodeType("svg").create(null, textNodes(text)),
    ),
  },
  {
    weight: 1,
    arbitrary: fc
      .tuple(
        fc.constantFrom("artifact", "page_chip"),
        fc.constantFrom(...hrefs),
        plainText,
        fc.boolean(),
      )
      .map(([name, href, title, inline]) =>
        name === "artifact"
          ? nodeType(name).create({ href, title, inline })
          : nodeType(name).create({ href, title }),
      ),
  },
  { weight: 1, arbitrary: tableArbitrary },
  {
    weight: 1,
    arbitrary: fc
      .constantFrom(...rawBlocks)
      .map((text) => nodeType("raw").create(null, schema.text(text))),
  },
);

export function blockArbitrary(depth: number): fc.Arbitrary<Node> {
  if (depth <= 0) return leafBlock;
  const children = fc.array(blockArbitrary(depth - 1), { maxLength: 3 });
  const item = fc
    .tuple(fc.constantFrom(null, true, false), children)
    .map(([checked, content]) =>
      nodeType("list_item").create(
        { checked },
        content.length > 0 ? content : [nodeType("paragraph").create()],
      ),
    );
  const items = fc.array(item, { minLength: 1, maxLength: 3 });
  return fc.oneof(
    { weight: 6, arbitrary: leafBlock },
    {
      weight: 1,
      arbitrary: children.map((content) =>
        nodeType("blockquote").create(null, filled(content)),
      ),
    },
    {
      weight: 1,
      arbitrary: fc
        .tuple(fc.constantFrom(...calloutKinds), children)
        .map(([kind, content]) =>
          nodeType("callout").create({ kind }, filled(content)),
        ),
    },
    {
      weight: 1,
      arbitrary: items.map((list) =>
        nodeType("bullet_list").create(null, list),
      ),
    },
    {
      weight: 1,
      arbitrary: fc
        .tuple(fc.integer({ min: 0, max: 12 }), items)
        .map(([order, list]) =>
          nodeType("ordered_list").create({ order }, list),
        ),
    },
    {
      weight: 1,
      arbitrary: fc
        .tuple(plainText, children)
        .map(([summary, content]) =>
          nodeType("toggle").create(null, [
            nodeType("toggle_summary").create(null, textNodes(summary)),
            ...content,
          ]),
        ),
    },
  );
}

function filled(content: Node[]): Node[] {
  return content.length > 0 ? content : [nodeType("paragraph").create()];
}

export const docArbitrary: fc.Arbitrary<Node> = fc
  .array(blockArbitrary(3), { minLength: 1, maxLength: 5 })
  .map((blocks) => schema.topNodeType.create(null, blocks));

export function typesIn(doc: Node): { nodes: Set<string>; marks: Set<string> } {
  const nodes = new Set<string>([doc.type.name]);
  const marks = new Set<string>();
  doc.descendants((node) => {
    nodes.add(node.type.name);
    for (const mark of node.marks) marks.add(mark.type.name);
  });
  return { nodes, marks };
}
