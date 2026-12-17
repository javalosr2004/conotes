import {
  jobNameSchema,
  jobPromptSchema,
  scheduleSchema,
} from "@conotes/protocol";
import type {
  AgentChoice,
  JobView,
  Schedule,
  ServerMessage,
} from "@conotes/protocol";
import type { OutgoingMessage } from "../connection/messages";
import { createStore } from "../state/store";
import type { Store } from "../state/store";

export interface JobsState {
  jobs: ReadonlyMap<string, JobView>;
  refused: ReadonlyMap<string, string>;
}

const noJobs: JobsState = { jobs: new Map(), refused: new Map() };

export interface JobFields {
  name: string;
  prompt: string;
  schedule: Schedule | null;
}

export function asSentence(text: string): string {
  const trimmed = text.trim();
  const capital = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capital) ? capital : `${capital}.`;
}

export function fieldsProblem(fields: JobFields): string | null {
  const results = [
    fields.name === "" ? null : jobNameSchema.safeParse(fields.name),
    fields.prompt === "" ? null : jobPromptSchema.safeParse(fields.prompt),
    scheduleSchema.nullable().safeParse(fields.schedule),
  ];
  const issue = results.flatMap((result) =>
    result === null || result.success ? [] : result.error.issues,
  )[0];
  return issue === undefined ? null : asSentence(issue.message);
}

export interface Jobs {
  state: Store<JobsState>;
  receive: (message: ServerMessage) => void;
  create: (
    fields: JobFields,
    agent: AgentChoice,
    webhook: boolean,
  ) => { jobId: string; chatId: string };
  edit: (jobId: string, fields: JobFields) => void;
  pause: (jobId: string, paused: boolean) => void;
  setWebhook: (jobId: string, enabled: boolean) => void;
  runNow: (jobId: string) => void;
  remove: (jobId: string) => void;
  forgetRefusal: (jobId: string) => void;
}

export function jobOfChat(
  state: JobsState,
  chatId: string | null,
): JobView | null {
  if (chatId === null) return null;
  return [...state.jobs.values()].find((job) => job.chatId === chatId) ?? null;
}

function without<Value>(
  map: ReadonlyMap<string, Value>,
  key: string,
): ReadonlyMap<string, Value> {
  if (!map.has(key)) return map;
  const next = new Map(map);
  next.delete(key);
  return next;
}

function reduceJobs(state: JobsState, message: ServerMessage): JobsState {
  if (message.type === "jobs.listed") {
    return {
      ...state,
      jobs: new Map(message.jobs.map((job) => [job.id, job])),
    };
  }
  if (message.type === "job.changed") {
    return {
      jobs: new Map(state.jobs).set(message.job.id, message.job),
      refused: without(state.refused, message.job.id),
    };
  }
  if (message.type === "job.removed") {
    return { ...state, jobs: without(state.jobs, message.jobId) };
  }
  if (
    message.type === "error" &&
    message.request?.startsWith("job.") === true &&
    message.id !== undefined
  ) {
    return {
      ...state,
      refused: new Map(state.refused).set(message.id, message.message),
    };
  }
  return state;
}

export function createJobs(transport: {
  send: (message: OutgoingMessage) => void;
  newId: () => string;
}): Jobs {
  const state = createStore<JobsState>(noJobs);
  const { send } = transport;
  return {
    state,
    receive: (message) => {
      state.update((jobs) => reduceJobs(jobs, message));
    },
    forgetRefusal: (jobId) => {
      state.update((jobs) => ({
        ...jobs,
        refused: without(jobs.refused, jobId),
      }));
    },
    create: (fields, agent, webhook) => {
      const jobId = transport.newId();
      const chatId = transport.newId();
      send({ type: "job.create", jobId, chatId, agent, ...fields });
      if (webhook) send({ type: "job.webhook", jobId, enabled: true });
      return { jobId, chatId };
    },
    edit: (jobId, fields) => {
      send({ type: "job.edit", jobId, ...fields });
    },
    pause: (jobId, paused) => {
      send({ type: "job.pause", jobId, paused });
    },
    setWebhook: (jobId, enabled) => {
      send({ type: "job.webhook", jobId, enabled });
    },
    runNow: (jobId) => {
      send({ type: "job.runNow", jobId, turnId: transport.newId() });
    },
    remove: (jobId) => {
      send({ type: "job.delete", jobId });
    },
  };
}
