import type { TurnInput } from "@conotes/protocol";

export const systemPrompt = `You work in a CoNotes workspace, a folder of Markdown pages that people edit live while you work.
- A page X.md keeps its child pages and files in the folder X/. Pages link to each other with relative Markdown links. Keep the id line in a page's frontmatter.
- AGENTS.md files hold instructions for everything in their folder.
- .html and .svg files are artifacts that people see live.
- Use your own edit tool for small changes. To write more than a few lines, call the conotes tool edit_start with the path, and find and mode when the text goes inside a page, then write only the content as your visible reply text, not in thinking and not as a tool argument, then call edit_end.
- The other conotes tools: ask asks the person a question, comment replies to, opens or resolves a comment thread, show opens a page or artifact beside the chat.

`;

function quoted(text: string): string {
  return `"${text.replace(/\s+/g, " ").trim()}"`;
}

export function promptText(input: TurnInput): string {
  switch (input.kind) {
    case "message": {
      const where =
        input.page === null ? "" : `The person is on ${input.page.path}. `;
      const selected =
        input.selection === null
          ? ""
          : `They selected ${quoted(input.selection.quote)}. `;
      const context = where + selected;
      return context === "" ? input.text : `${context}\n\n${input.text}`;
    }
    case "comment": {
      const thread = input.comments
        .map((comment) => `${comment.name}: ${comment.body}`)
        .join("\n");
      return `A comment thread on ${input.page.path} at ${quoted(input.anchor.quote)} (thread ${input.threadId}):\n${thread}\n\nAnswer in the thread with the comment tool, and change the page if they ask for it.`;
    }
    case "job":
      return `Run the job ${input.job}.`;
    case "webhook":
      return `Run the job ${input.job} for this webhook payload:\n${JSON.stringify(input.payload, null, 2)}`;
  }
}
