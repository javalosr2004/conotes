import type { Scenario } from "@conotes/runtime";

const folder =
  "packages/runtime/src/agents/fake/testing/a-folder-name-that-keeps-going-without-a-single-space";
export const longPage =
  "Quarterly-planning-notes-for-the-agent-chat-overflow-investigation-that-never-ends";
const longFile = `${longPage}.md`;
const longSvg =
  "assets/anillustrationwithafilenamefartoolongtofitinsidethechatpanel.svg";
export const longPath = `${folder}/averyveryverylongfilenamewithoutanyspacesorbreaks.config.ts`;
const longUrl =
  "https://example.com/conotes/blob/feature/agent-chat-cards-overflow-when-paths-are-long/packages/web/src/chat/parts/Prompts.tsx#L1-L200";
export const longCommand = `pnpm --filter @conotes/runtime exec node --import tsx --test ${longPath} --test-name-pattern=everycardstaysinsidethepanelnomatterhowlongthewordsget`;
const wideLine = `const settings = { ${Array.from({ length: 12 }, (_, index) => `option${String(index)}: "${"x".repeat(12)}"`).join(", ")} };`;

export const longReplyEnd = "Every card should stay inside the panel.";

const reply = [
  "## Averyveryverylongheadingwithoutanyspacesthatcouldpushthepanelwiderthanitshouldbe",
  `The file is at \`${longPath}\` and the source is ${longUrl}.`,
  [
    "| Column | Path | Command | Branch |",
    "| --- | --- | --- | --- |",
    `| one | ${longPath} | ${longCommand} | feature/agent-chat-cards-overflow-when-paths-are-long |`,
  ].join("\n"),
  "```ts\n" + wideLine + "\n```",
  longReplyEnd,
].join("\n\n");

const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 40"><rect width="40" height="30" fill="#5b82a6"/></svg>\n';

export const longScenarios: Record<string, Scenario> = {
  "Show me long content": {
    steps: [
      {
        type: "toolCall",
        toolCallId: "long-read",
        title: `Read ${longPath}`,
        kind: "read",
        name: "Read",
        rawInput: { file_path: longPath },
      },
      { type: "toolCallUpdate", toolCallId: "long-read", status: "completed" },
      {
        type: "toolCall",
        toolCallId: "long-run",
        title: `Run ${longCommand}`,
        kind: "execute",
        name: "Bash",
        rawInput: { command: longCommand },
      },
      { type: "toolCallUpdate", toolCallId: "long-run", status: "failed" },
      {
        type: "toolCall",
        toolCallId: "long-fetch",
        title: `Fetch ${longUrl}`,
        kind: "fetch",
        name: "WebFetch",
        rawInput: { url: longUrl, prompt: "Summarize" },
      },
      { type: "toolCallUpdate", toolCallId: "long-fetch", status: "completed" },
      {
        type: "toolCall",
        toolCallId: "long-write",
        title: `Write ${longFile}`,
        kind: "edit",
        name: "Write",
        rawInput: { file_path: longFile, content: "# Notes\n" },
        locations: [{ path: longFile }],
      },
      { type: "writeFile", path: longFile, content: "# Notes\n" },
      { type: "toolCallUpdate", toolCallId: "long-write", status: "completed" },
      { type: "writeFile", path: longSvg, content: svg },
      {
        type: "callTool",
        toolCallId: "long-show",
        server: "conotes",
        tool: "show",
        input: { path: longSvg },
      },
      { type: "text", text: reply },
    ],
  },
  "Ask me something long": {
    steps: [
      {
        type: "toolCall",
        toolCallId: "long-ask-run",
        title: `Run ${longCommand}`,
        kind: "execute",
        name: "Bash",
        rawInput: { command: longCommand },
      },
      {
        type: "permission",
        toolCallId: "long-ask-run",
        title: `Run ${longCommand}`,
      },
      {
        type: "toolCallUpdate",
        toolCallId: "long-ask-run",
        status: "completed",
      },
      {
        type: "callTool",
        toolCallId: "long-question",
        server: "conotes",
        tool: "ask",
        input: {
          question: `Should the config at ${longPath} keep its name?`,
          choices: [`Keep ${longPath.slice(folder.length + 1)}`, "Rename it"],
        },
      },
      { type: "text", text: "Kept it." },
    ],
  },
};
