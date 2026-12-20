import { readdir } from "node:fs/promises";

export async function freeName(folder: string, name: string): Promise<string> {
  const key = (each: string): string => each.normalize("NFC").toLowerCase();
  const names = await readdir(folder).catch((): string[] => []);
  const taken = new Set(names.map(key));
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";
  let free = name;
  for (let count = 2; taken.has(key(free)); count += 1) {
    free = `${stem} ${String(count)}${extension}`;
  }
  return free;
}
