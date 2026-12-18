import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Scenario } from "@conotes/runtime";

const folder = join(
  import.meta.dirname,
  "..",
  "..",
  "examples",
  "plugins",
  "checklist",
);
const source = (name: string): string =>
  readFileSync(join(folder, name), "utf8");
const manifest = source("manifest.json");
const script = source("main.js");

function proposal(
  id: string,
  files: Record<string, string>,
  update?: string,
): Scenario {
  return {
    steps: [
      { type: "text", text: "Reading how plugins work." },
      {
        type: "callTool",
        toolCallId: `${id}-guide`,
        server: "conotes",
        tool: "plugin_guide",
        input: {},
      },
      {
        type: "callTool",
        toolCallId: `${id}-propose`,
        server: "conotes",
        tool: "propose_plugin",
        input: {
          files: Object.entries(files).map(([path, content]) => ({
            path,
            content,
          })),
          ...(update === undefined ? {} : { update }),
        },
      },
      { type: "text", text: "That is the plugin." },
    ],
  };
}

export const pluginScenarios: Record<string, Scenario> = {
  "Make me a checklist block": proposal("new", {
    "manifest.json": manifest,
    "main.js": script,
    "styles.css": source("styles.css"),
  }),
  "Say left instead of done": proposal(
    "update",
    {
      "manifest.json": manifest.replace("1.0.0", "1.1.0"),
      "main.js": script.replace(
        "`${done} of ${lines.length} done`",
        "`${lines.length - done} left`",
      ),
    },
    "checklist",
  ),
  "Break the checklist": proposal(
    "broken",
    {
      "manifest.json": manifest.replace("1.0.0", "1.2.0"),
      "main.js": 'export default () => { throw new Error("no list"); };\n',
    },
    "checklist",
  ),
};

export const launchPage = `# Launch

Ask Mara about the room **due:2026-10-01**, then print the badges done:2026-09-20.

\`\`\`checklist
[ ] Book the room
[x] Send the agenda
[ ] Order the badges
\`\`\`

In code it stays \`due:2026-10-01\`.
`;
