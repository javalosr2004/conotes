export const stateFolderName = ".conotes";

export function isStatePath(path: string): boolean {
  const parts: string[] = [];
  for (const part of path.normalize("NFC").split(/[\\/]/)) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts[0]?.toLowerCase() === stateFolderName;
}
