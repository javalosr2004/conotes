import { z } from "zod";

const openKey = "conotes:open-computers";

const openSchema = z.record(z.string(), z.boolean());

type OpenComputers = z.infer<typeof openSchema>;

function readOpen(): OpenComputers {
  try {
    return openSchema.parse(JSON.parse(localStorage.getItem(openKey) ?? ""));
  } catch {
    return {};
  }
}

export function startsOpen(
  runtime: { id: string; online: boolean },
  alone: boolean,
): boolean {
  return readOpen()[runtime.id] ?? (alone || runtime.online);
}

export function rememberOpen(runtimeId: string, open: boolean): void {
  try {
    localStorage.setItem(
      openKey,
      JSON.stringify({ ...readOpen(), [runtimeId]: open }),
    );
  } catch {
    return;
  }
}
