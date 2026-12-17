import { jobFileSchema } from "@conotes/protocol";
import type { JobFile } from "@conotes/protocol";
import type { StateFiles } from "../disk/stateFiles";
import {
  frontmatterField,
  frontmatterOf,
  withFrontmatterField,
} from "../workspace/frontmatter";
import { readdir } from "node:fs/promises";

const folder = "jobs";

export function foldedName(name: string): string {
  return name.normalize("NFC").toLowerCase();
}

export function jobPath(name: string): string {
  return `${folder}/${name}.md`;
}

export function jobFileText(job: JobFile): string {
  const fields: [string, string | null][] = [
    ["id", job.id],
    ["owner", job.owner],
    ["chat", job.chatId],
    ["schedule", job.schedule?.cron ?? null],
    ["timeZone", job.schedule?.timeZone ?? null],
    ["paused", job.paused ? "true" : null],
    ["webhook", job.webhook],
    ["since", job.since],
  ];
  const frontmatter = fields.reduce(
    (text, [key, value]) => withFrontmatterField(text, key, value),
    "",
  );
  return `${frontmatter}${job.prompt}\n`;
}

export function parseJobFile(name: string, text: string): JobFile | null {
  const frontmatter = frontmatterOf(text);
  const field = (key: string): string | null =>
    frontmatterField(frontmatter, key);
  const cron = field("schedule");
  const parsed = jobFileSchema.safeParse({
    id: field("id"),
    name,
    owner: field("owner"),
    chatId: field("chat"),
    prompt: text.slice(frontmatter.length),
    schedule:
      cron === null ? null : { cron, timeZone: field("timeZone") ?? "UTC" },
    paused: field("paused") === "true",
    webhook: field("webhook"),
    since: field("since"),
  });
  return parsed.success ? parsed.data : null;
}

export async function readJobFiles(state: StateFiles): Promise<JobFile[]> {
  const names = await readdir(state.path(folder)).catch(() => []);
  const jobs: JobFile[] = [];
  for (const file of names.toSorted()) {
    if (!file.endsWith(".md")) continue;
    const text = await state.read(`${folder}/${file}`);
    const job =
      text === null ? null : parseJobFile(file.slice(0, -".md".length), text);
    if (job === null) console.error(`Skipped the unreadable job ${file}`);
    else jobs.push(job);
  }
  return jobs;
}
