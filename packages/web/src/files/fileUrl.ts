export function workspaceFileUrl(path: string): string {
  return "/files/" + path.split("/").map(encodeURIComponent).join("/");
}

export function linkedFileUrl(folder: string, src: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith("/")) return src;
  const parts = folder === "" ? [] : folder.split("/");
  for (const part of decodeURI(src).split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "." && part !== "") parts.push(part);
  }
  return workspaceFileUrl(parts.join("/"));
}
