function separatorOf(path: string): string {
  return path.includes("\\") && !path.includes("/") ? "\\" : "/";
}

export function shortPath(path: string, home: string): string {
  if (path === home) return "~";
  const separator = separatorOf(home);
  const prefix = home.endsWith(separator) ? home : `${home}${separator}`;
  return path.startsWith(prefix)
    ? `~${separator}${path.slice(prefix.length)}`
    : path;
}

export function joinPath(folder: string, name: string): string {
  const separator = separatorOf(folder);
  return folder.endsWith(separator)
    ? `${folder}${name}`
    : `${folder}${separator}${name}`;
}
