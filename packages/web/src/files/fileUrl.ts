export function workspaceFileUrl(
  filesRoot: string,
  path: string,
  version?: string,
): string {
  const url = filesRoot + path.split("/").map(encodeURIComponent).join("/");
  return version === undefined
    ? url
    : `${url}?v=${encodeURIComponent(version)}`;
}

export function linkedPath(folder: string, href: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("/")) return null;
  if (href.startsWith("#")) return null;
  const parts = folder === "" ? [] : folder.split("/");
  let target: string;
  try {
    target = decodeURIComponent(href.split(/[?#]/)[0] ?? "");
  } catch {
    return null;
  }
  for (const part of target.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "." && part !== "") parts.push(part);
  }
  return parts.length === 0 ? null : parts.join("/");
}

export function linkedFileUrl(
  filesRoot: string,
  folder: string,
  href: string,
): string {
  const path = linkedPath(folder, href);
  return path === null ? href : workspaceFileUrl(filesRoot, path);
}
