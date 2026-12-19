import { z } from "zod";
import { pluginIdSchema } from "../plugins";
import { jobNameSchema, jobPromptSchema, timeZoneSchema } from "../jobs/job";

const text = z.string().min(1);

const aboutJobs =
  "A job is instructions CoNotes gives an agent on a schedule, when its webhook is called, or when started. Each job has its own chat, and every run shows up there. A run acts as the person whose turn created the job, with their access to this workspace at that time, using this same agent on this same computer. If the computer is off, the run waits for it.";

const jobName = jobNameSchema.describe("The job's name, as list_jobs shows it");

const cron = z
  .string()
  .min(1)
  .max(100)
  .describe(
    "Five cron fields: minute hour day-of-month month day-of-week. Examples: '0 9 * * 1-5' is weekdays at 9:00, '*/15 * * * *' is every 15 minutes, '30 18 * * 0' is Sundays at 18:30.",
  );

const timeZone = timeZoneSchema.describe(
  "The IANA time zone the cron is read in, such as Europe/Berlin or America/New_York.",
);

const webhook = z
  .boolean()
  .describe(
    "true gives the job a private web address that starts a run when called with POST, its body passed to the agent as data. false removes it.",
  );

export const serverTools = {
  comment: {
    description:
      "List threads with action list and path. Reply to, open or resolve a comment thread. reply needs threadId and body, open needs path, find and body, resolve needs threadId.",
    input: z.object({
      action: z.enum(["reply", "open", "resolve", "list"]),
      threadId: z.uuid().optional(),
      path: text.optional().describe("The page to comment on"),
      find: text
        .max(100_000)
        .optional()
        .describe("The exact text the comment is about"),
      body: z.string().trim().min(1).max(20_000).optional(),
    }),
    paths: ["path"],
  },
  list_jobs: {
    description: `List the jobs of the person you work for in this workspace, with each one's schedule, next run, webhook and instructions. ${aboutJobs}`,
    input: z.object({}),
    paths: [],
  },
  create_job: {
    description: `Create a job for the person you work for. ${aboutJobs} Give cron and timeZone for a schedule; with neither, the job runs only when started or by its webhook. The result names the job's chat and its next run.`,
    input: z.object({
      name: jobNameSchema.describe(
        "A short unique name. It is also the title of the job's chat.",
      ),
      instructions: jobPromptSchema.describe(
        "What the agent should do on each run, written as a message to it.",
      ),
      cron: cron.optional(),
      timeZone: timeZone.optional(),
      webhook: webhook.optional(),
    }),
    paths: [],
  },
  update_job: {
    description: `Change one of the person's jobs. Give only what changes. ${aboutJobs}`,
    input: z.object({
      job: jobName,
      name: jobNameSchema.optional().describe("A new name"),
      instructions: jobPromptSchema.optional(),
      cron: cron
        .nullable()
        .optional()
        .describe(
          "A new schedule in five cron fields, or null to remove the schedule so the job runs only when started or by its webhook.",
        ),
      timeZone: timeZone.optional(),
      paused: z
        .boolean()
        .optional()
        .describe(
          "true pauses the schedule and webhook; false resumes, with no catching up.",
        ),
      webhook: webhook.optional(),
    }),
    paths: [],
  },
  run_job: {
    description:
      "Start a run of one of the person's jobs now, in the job's chat. It does not wait for the run to finish. A job cannot start itself from its own chat.",
    input: z.object({ job: jobName }),
    paths: [],
  },
  delete_job: {
    description:
      "Delete one of the person's jobs. Its chat and past runs stay.",
    input: z.object({ job: jobName }),
    paths: [],
  },
  plugin_guide: {
    description:
      "How to write a CoNotes plugin: the manifest, the whole plugin API as TypeScript types, the rules and a complete example. Read it before writing or changing a plugin.",
    input: z.object({}),
    paths: [],
  },
  list_plugins: {
    description:
      "List the plugins of the person you work for: id, version, whether each is on, what it draws, and the last error it reported. Plugins belong to one person and run in every workspace they open on this CoNotes.",
    input: z.object({}),
    paths: [],
  },
  read_plugin: {
    description:
      "Read the files of one of the person's installed plugins, so you can change it. Give path for one file.",
    input: z.object({
      id: pluginIdSchema.describe("The plugin's id, as list_plugins shows it"),
      path: text.optional(),
    }),
    paths: [],
  },
  propose_plugin: {
    description:
      "Offer the person a new plugin or an update. It shows in this chat as a card with the files, and only the person can install it. This waits for their answer and says whether they installed it, dismissed it, or it failed to start and why. Do not also save the files in the workspace.",
    input: z.object({
      files: z
        .array(
          z.object({
            path: text.describe("Such as manifest.json, main.js or styles.css"),
            content: z.string(),
          }),
        )
        .min(1)
        .max(200),
      update: pluginIdSchema
        .optional()
        .describe(
          "The id of the installed plugin this changes. Send only the files that change; the others stay as they are. Raise the version in manifest.json.",
        ),
    }),
    paths: [],
  },
} satisfies Record<
  string,
  { description: string; input: z.ZodObject; paths: readonly string[] }
>;

export type ServerToolName = keyof typeof serverTools;

export type ServerToolHandler<Context> = (
  context: Context,
  input: unknown,
) => Promise<string>;

export function isServerTool(name: string): name is ServerToolName {
  return Object.hasOwn(serverTools, name);
}

export class ToolInputError extends Error {}

export function handleTool<Schema extends z.ZodObject, Context>(
  schema: Schema,
  run: (context: Context, input: z.infer<Schema>) => Promise<string>,
): ServerToolHandler<Context> {
  return (context, input) => {
    const parsed = schema.safeParse(input);
    if (!parsed.success) {
      throw new ToolInputError(z.prettifyError(parsed.error));
    }
    return run(context, parsed.data);
  };
}
