import type { AgentChoice, AgentStatus } from "@conotes/protocol";
import { z } from "zod";

const picksKey = "conotes:agent-picks";

const picksSchema = z.record(
  z.string(),
  z.object({ model: z.string().optional(), effort: z.string().optional() }),
);

type Picks = z.infer<typeof picksSchema>;

function readPicks(): Picks {
  try {
    return picksSchema.parse(JSON.parse(localStorage.getItem(picksKey) ?? ""));
  } catch {
    return {};
  }
}

function offered(
  value: string | undefined,
  choices: AgentStatus["models"] | undefined,
): string | undefined {
  if (value === undefined || choices === undefined) return undefined;
  return choices.some((choice) => choice.id === value) ? value : undefined;
}

export function withLastPicks(
  choice: AgentChoice,
  agent: AgentStatus | undefined,
): AgentChoice {
  const last = readPicks()[choice.agent];
  const model = choice.model ?? offered(last?.model, agent?.models);
  const effort = choice.effort ?? offered(last?.effort, agent?.efforts);
  return {
    ...choice,
    ...(model === undefined ? {} : { model }),
    ...(effort === undefined ? {} : { effort }),
  };
}

export function rememberPicks(choice: AgentChoice): void {
  if (choice.model === undefined && choice.effort === undefined) return;
  const picks = readPicks();
  picks[choice.agent] = {
    ...(choice.model === undefined ? {} : { model: choice.model }),
    ...(choice.effort === undefined ? {} : { effort: choice.effort }),
  };
  try {
    localStorage.setItem(picksKey, JSON.stringify(picks));
  } catch {
    return;
  }
}
