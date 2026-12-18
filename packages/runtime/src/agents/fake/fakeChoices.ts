import type { SessionConfigOption } from "@agentclientprotocol/sdk";
import { z } from "zod";

export const fakeChoicesSchema = z.object({
  models: z.array(z.string()).min(1),
  efforts: z.array(z.string()).min(1),
});

export type FakeChoices = z.infer<typeof fakeChoicesSchema>;

function select(
  id: string,
  category: string,
  values: readonly string[],
  current: string | undefined,
): SessionConfigOption {
  return {
    id,
    name: id,
    category,
    type: "select",
    currentValue: current ?? values[0] ?? "",
    options: values.map((value) => ({
      value,
      name: value.charAt(0).toUpperCase() + value.slice(1),
    })),
  };
}

type Picked = Readonly<Record<string, unknown>>;

function pickedValue(picked: Picked, id: string): string | undefined {
  const value = picked[id];
  return typeof value === "string" ? value : undefined;
}

export function choiceOptions(
  choices: FakeChoices | undefined,
  picked: Picked = {},
): { configOptions: SessionConfigOption[] } {
  if (choices === undefined) return { configOptions: [] };
  return {
    configOptions: [
      select("model", "model", choices.models, pickedValue(picked, "model")),
      select(
        "effort",
        "thought_level",
        choices.efforts,
        pickedValue(picked, "effort"),
      ),
    ],
  };
}

export function choicesText(
  choices: FakeChoices | undefined,
  picked: Picked = {},
): string {
  const model = pickedValue(picked, "model") ?? choices?.models[0] ?? "none";
  const effort = pickedValue(picked, "effort") ?? choices?.efforts[0] ?? "none";
  return `Model: ${model} · effort: ${effort}`;
}
