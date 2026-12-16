import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/source-serif-4/400.css";
import "@fontsource/source-serif-4/400-italic.css";
import "@fontsource/source-serif-4/600.css";
import "./harness.css";
import { parseMarkdown } from "@conotes/core";
import type { StepJson } from "@conotes/protocol";
import { createEditor } from "../index";
import type { EditorHandle, Peer } from "../index";

const sample = `# A page to look at

Some **bold**, *italic*, ~~struck~~ and \`code\` text, with [a link](https://example.com).

## Lists

- One
- Two
  - Nested
- [ ] A task
- [x] A done task

1. First
2. Second

> A quote that runs long enough to wrap onto a second line in the column.

> [!WARNING]
> A callout with a warning.

<details>
<summary>A toggle</summary>

Hidden until opened.

</details>

\`\`\`ts
const answer = 42;
\`\`\`

---

| Quarter | Revenue | Notes |
| :------ | ------: | ----- |
| Q1 | 120 | Started |
| Q2 | 180 | Grew |

\`\`\`chart
{"type":"bar","title":"Net change by region","unit":"%","data":[{"label":"North America","value":12},{"label":"Europe","value":-4},{"label":"Asia Pacific and Oceania","value":18},{"label":"Latin America","value":7}]}
\`\`\`

\`\`\`chart
{"type":"line","title":"Weekly users","unit":"","data":[{"label":"W1","value":1200},{"label":"W2","value":1800},{"label":"W3","value":1600},{"label":"W4","value":2600}]}
\`\`\`

\`\`\`svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 60"><rect x="4" y="4" width="192" height="52" rx="8" fill="#5b82a6"/><text x="100" y="36" fill="#fff" text-anchor="middle" font-family="sans-serif">SVG block</text></svg>
\`\`\`

[Q1 plan](Roadmap/Q1%20plan.md)
`;

const people = [
  { clientId: "tab-a", name: "Ana", color: "#5b82a6", agent: false },
  { clientId: "tab-b", name: "Claude", color: "#a8844c", agent: true },
];

const doc: unknown = parseMarkdown(sample).doc.toJSON();
const log: StepJson[] = [];
const editors: EditorHandle[] = [];
const peers = new Map<string, Peer>();
const root = document.getElementById("pages");

function broadcast(steps: StepJson[], clientId: string): void {
  setTimeout(() => {
    for (const editor of editors) editor.receiveSteps(steps, clientId);
  }, 60);
}

for (const person of people) {
  const page = document.createElement("section");
  page.className = "page";
  const name = document.createElement("header");
  name.className = "pane-name";
  name.textContent = person.name;
  name.style.setProperty("--person", person.color);
  const column = document.createElement("div");
  column.className = "pane-column";
  page.append(name, column);
  root?.append(page);
  const editor = createEditor(column, {
    doc,
    version: 0,
    clientId: person.clientId,
    title: "Harness",
    onSteps(batch) {
      if (batch.version !== log.length) return;
      log.push(...batch.steps);
      broadcast(batch.steps, person.clientId);
    },
    onChange(snapshot) {
      const known = peers.get(person.clientId)?.selection;
      const { anchor, head } = snapshot.selection;
      if (known?.anchor === anchor && known.head === head) return;
      peers.set(person.clientId, { ...person, selection: { anchor, head } });
      for (const other of editors) other.setPeers([...peers.values()]);
    },
  });
  editors.push(editor);
}
