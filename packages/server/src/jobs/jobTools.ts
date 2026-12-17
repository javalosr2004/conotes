import { randomUUID } from "node:crypto";
import { nextRunWords, scheduleWords } from "@conotes/core";
import { handleTool, serverTools } from "@conotes/protocol";
import type {
  JobFile,
  JobView,
  Schedule,
  ServerToolHandler,
  ServerToolName,
} from "@conotes/protocol";
import type { RunningTurn } from "../agents/agentContext";
import { RequestError } from "../workspace/requestError";
import { foldedName } from "./jobFiles";
import type { JobRequest, Jobs } from "./jobs";

export interface JobPlan {
  jobId: string | null;
  manages: boolean;
  requests: JobRequest[];
}

type JobToolName = Exclude<ServerToolName, "comment">;

const instructionsShown = 500;

function scheduleFrom(
  cron: string | null | undefined,
  timeZone: string | undefined,
  current: Schedule | null,
): Schedule | null {
  if (cron === null) return null;
  if (cron === undefined && timeZone === undefined) return current;
  const nextCron =
    cron === undefined ? current?.cron : cron.trim().split(/\s+/).join(" ");
  const zone = timeZone ?? current?.timeZone;
  if (nextCron === undefined) {
    throw new RequestError("bad-message", "Give cron along with timeZone");
  }
  if (zone === undefined) {
    throw new RequestError(
      "bad-message",
      "Give timeZone along with cron, such as Europe/Berlin",
    );
  }
  return { cron: nextCron, timeZone: zone };
}

function named(own: readonly JobFile[], name: string): JobFile {
  const job = own.find((file) => foldedName(file.name) === foldedName(name));
  if (job !== undefined) return job;
  throw new RequestError(
    "not-found",
    own.length === 0
      ? `There is no job named ${name}. The person has no jobs here yet`
      : `There is no job named ${name}. Their jobs are ${own.map((file) => file.name).join(", ")}`,
  );
}

function scheduleText(schedule: Schedule | null): string {
  return schedule === null
    ? "no schedule, runs when started"
    : `${scheduleWords(schedule, schedule.timeZone)} (cron ${schedule.cron}, ${schedule.timeZone})`;
}

function describe(job: JobView, now: number): string {
  const zone = job.schedule?.timeZone ?? "UTC";
  const next = job.paused
    ? "Paused."
    : job.nextRunAt === null
      ? "No run is scheduled."
      : `Next run ${nextRunWords(job.nextRunAt, now, zone)} ${zone} time (${job.nextRunAt}).`;
  const hook =
    job.webhookPath === null
      ? ""
      : ` Its webhook: POST to ${job.webhookPath} on this CoNotes server.`;
  return `${job.name}: ${scheduleText(job.schedule)}. ${next}${hook} Runs show in its chat “${job.name}”.`;
}

function instructions(job: JobView): string {
  const text =
    job.prompt.length > instructionsShown
      ? `${job.prompt.slice(0, instructionsShown)}…`
      : job.prompt;
  return `Instructions: ${text}`;
}

export function jobTools(
  jobs: Jobs,
  now: () => number,
  hopsAfter: (turn: RunningTurn) => number,
): Record<JobToolName, ServerToolHandler<RunningTurn>> {
  const act = async (
    turn: RunningTurn,
    decide: (own: readonly JobFile[]) => JobPlan,
    done: (job: JobView) => string,
    hops = 0,
  ): Promise<string> => {
    const [job] = await jobs.act(turn.startedBy.userId, decide, hops);
    if (job === undefined) throw new RequestError("not-found", "No such job");
    return done(job);
  };
  const plainly = (job: JobFile, manages: boolean, request: JobRequest) => ({
    jobId: job.id,
    manages,
    requests: [request],
  });
  return {
    list_jobs: handleTool(serverTools.list_jobs.input, async (turn) => {
      const views = await jobs.act(turn.startedBy.userId, () => ({
        jobId: null,
        manages: false,
        requests: [],
      }));
      return views.length === 0
        ? "The person has no jobs in this workspace."
        : views
            .map((job) => `${describe(job, now())}\n${instructions(job)}`)
            .join("\n\n");
    }),
    create_job: handleTool(serverTools.create_job.input, (turn, input) => {
      const jobId = randomUUID();
      const requests: JobRequest[] = [
        {
          v: 1,
          type: "job.create",
          jobId,
          chatId: randomUUID(),
          agent: turn.agent,
          name: input.name,
          prompt: input.instructions,
          schedule: scheduleFrom(input.cron, input.timeZone, null),
        },
      ];
      if (input.webhook === true) {
        requests.push({ v: 1, type: "job.webhook", jobId, enabled: true });
      }
      return act(
        turn,
        () => ({ jobId, manages: true, requests }),
        (job) => `Created the job ${describe(job, now())}`,
      );
    }),
    update_job: handleTool(serverTools.update_job.input, (turn, input) =>
      act(
        turn,
        (own) => planUpdate(named(own, input.job), input),
        (job) => `Updated the job ${describe(job, now())}`,
      ),
    ),
    run_job: handleTool(serverTools.run_job.input, (turn, input) =>
      act(
        turn,
        (own) => {
          const job = named(own, input.job);
          if (job.chatId === turn.chatId) {
            throw new RequestError(
              "bad-message",
              "A job cannot start itself from its own chat",
            );
          }
          return plainly(job, true, {
            v: 1,
            type: "job.runNow",
            jobId: job.id,
            turnId: randomUUID(),
          });
        },
        (job) =>
          `Started a run of ${job.name}. It shows in its chat “${job.name}”.`,
        hopsAfter(turn),
      ),
    ),
    delete_job: handleTool(
      serverTools.delete_job.input,
      async (turn, input) => {
        await jobs.act(turn.startedBy.userId, (own) => {
          const job = named(own, input.job);
          return plainly(job, false, {
            v: 1,
            type: "job.delete",
            jobId: job.id,
          });
        });
        return `Deleted the job ${input.job}. Its chat and past runs stay.`;
      },
    ),
  };
}

function planUpdate(
  job: JobFile,
  input: {
    name?: string | undefined;
    instructions?: string | undefined;
    cron?: string | null | undefined;
    timeZone?: string | undefined;
    paused?: boolean | undefined;
    webhook?: boolean | undefined;
  },
): JobPlan {
  const name = input.name ?? job.name;
  const prompt = input.instructions ?? job.prompt;
  const schedule = scheduleFrom(input.cron, input.timeZone, job.schedule);
  const paused = input.paused ?? job.paused;
  const webhook = input.webhook ?? job.webhook !== null;
  const address = { v: 1 as const, jobId: job.id };
  const edited =
    name !== job.name ||
    prompt !== job.prompt ||
    JSON.stringify(schedule) !== JSON.stringify(job.schedule);
  const requests: JobRequest[] = [];
  if (edited) {
    requests.push({ ...address, type: "job.edit", name, prompt, schedule });
  }
  if (paused !== job.paused) {
    requests.push({ ...address, type: "job.pause", paused });
  }
  if (webhook !== (job.webhook !== null)) {
    requests.push({ ...address, type: "job.webhook", enabled: webhook });
  }
  return {
    jobId: job.id,
    manages:
      edited || (job.paused && !paused) || (webhook && job.webhook === null),
    requests,
  };
}
