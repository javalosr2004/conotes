import { isAbsolute, join, relative } from "node:path";

export function homeRelative(folder: string, home: string): string {
  const inside = relative(home, folder);
  if (inside === "") return "~";
  return inside.startsWith("..") || isAbsolute(inside)
    ? folder
    : join("~", inside);
}
