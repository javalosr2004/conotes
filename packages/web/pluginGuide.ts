import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const api = join(import.meta.dirname, "src", "app", "api.ts");
const examples = join(import.meta.dirname, "..", "..", "examples", "plugins");

const rules = `CoNotes plugins

A plugin is a folder of plain files that runs in the browser tab of the person who installed it, in every workspace they open on this CoNotes. It can read and change everything that person can.

Making one for the person
- Write the files and call propose_plugin with them. The person sees a card with the files and decides. Only they can install it. The tool waits, then tells you what they chose and the error if it did not start.
- To change an installed plugin, call read_plugin, then propose_plugin with update set to its id, the changed files and a higher version.
- list_plugins shows what is installed and the last error each plugin reported, such as one from drawing a block.
- Prefer the smallest plugin that does what was asked. Say in one or two sentences what it does and how to use it.

Files
- manifest.json, as the Manifest type below. id is lowercase letters, digits and dashes and never changes. main is main.js unless you set it. Describe every block language and inline pattern the plugin draws in blocks and inline, with a short example: the card shows them to the person and agents read them to learn what they can write in pages.
- main.js: one ES module with no build step and no imports from other sites or packages. Relative imports of its own files work. The default export gets app and may return a function that cleans up.
- styles.css is optional. Start every class name with the plugin's id.

Rules
- Use only app and the DOM. Put nothing in window, and do not change CoNotes' own elements.
- Everything added through app is removed when the plugin stops. Clean up only your own timers and listeners.
- Use the theme's CSS variables: --paper, --shell, --ink, --soft, --muted, --line, --hover, --accent, --danger, --sans, --mono. People use dark and light themes and phones 390 px wide.
- Set text with textContent, never innerHTML with text from a page.
- Use real buttons, inputs and links with a name a screen reader can say.
- Keep data in the page where it can be: people and agents read and edit it there. app.storage is for settings and for what does not belong in a page.
- Nothing loads from other sites: no remote scripts, fonts, pictures or fetch.
`;

export function pluginGuide(example: string): string {
  const folder = join(examples, example);
  const files = readdirSync(folder)
    .toSorted()
    .map((name) => {
      const text = readFileSync(join(folder, name), "utf8").trim();
      return `=== ${name}\n${text}\n`;
    });
  return [
    rules,
    "The whole API, as TypeScript. Write JavaScript.\n",
    readFileSync(api, "utf8"),
    `A complete plugin, ${example}\n`,
    ...files,
  ].join("\n");
}
