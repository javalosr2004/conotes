import { orderFileSchema } from "@conotes/protocol";
import type { OrderFile } from "@conotes/protocol";
import { readTextOrNull, writeAtomically } from "../disk/files";
import { statePath } from "./workspaceFolder";

export async function readOrder(folder: string): Promise<OrderFile> {
  const text = await readTextOrNull(statePath(folder, "order.json"));
  if (text === null) return {};
  try {
    const parsed = orderFileSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

export async function writeOrder(
  folder: string,
  order: OrderFile,
): Promise<void> {
  await writeAtomically(
    statePath(folder, "tmp"),
    statePath(folder, "order.json"),
    `${JSON.stringify(order, null, 2)}\n`,
  );
}

const byName = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

export function orderedNames(
  names: readonly string[],
  manual: readonly string[] = [],
): string[] {
  const present = new Set(names);
  const listed = manual.filter((name) => present.has(name));
  const known = new Set(listed);
  const rest = names
    .filter((name) => !known.has(name))
    .sort((a, b) => byName.compare(a, b) || a.localeCompare(b));
  return [...listed, ...rest];
}
