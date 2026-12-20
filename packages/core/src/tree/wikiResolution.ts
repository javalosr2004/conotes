import { withoutMarkdownExtension } from "./markdownName";

function normalized(path: string): string | undefined {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.length === 0) return undefined;
      parts.pop();
    } else parts.push(part);
  }
  return parts.join("/");
}

export function wikiPagePath(from: string, target: string): string | undefined {
  const name = target.split("#")[0]?.trim() ?? "";
  if (!name || name.endsWith("/") || /(^|\/)\.{1,2}$/.test(name))
    return undefined;
  const relative =
    !name.startsWith("/") &&
    name.split("/").some((part) => part === "." || part === "..");
  return normalized(
    relative ? from.slice(0, from.lastIndexOf("/") + 1) + name : name,
  );
}

function nearest(
  from: string,
  target: string,
  paths: Iterable<string>,
): string | undefined {
  const name = target.split("#")[0]?.trim() ?? "";
  if (name === "") return target.startsWith("#") ? from : undefined;
  const folder = from.split("/").slice(0, -1);
  const relative = normalized([...folder, name].join("/"));
  const root = normalized(name);
  const key = (path: string): string =>
    withoutMarkdownExtension(path).toLowerCase();
  if (name.split("/").some((part) => part === "." || part === "..")) {
    const exact = wikiPagePath(from, name);
    return exact === undefined
      ? undefined
      : [...paths].find((path) => key(path) === key(exact));
  }
  const wanted = key(name.replace(/^\//, ""));
  const candidates = [...paths].filter((path) => {
    const candidate = key(path);
    if (name.startsWith("/")) return candidate === wanted;
    return (
      candidate === wanted ||
      (relative !== undefined && candidate === key(relative)) ||
      candidate.endsWith("/" + wanted)
    );
  });
  const distance = (path: string): number => {
    const parent = path.split("/").slice(0, -1);
    let common = 0;
    while (
      common < folder.length &&
      common < parent.length &&
      folder[common]?.toLowerCase() === parent[common]?.toLowerCase()
    )
      common++;
    return folder.length + parent.length - common * 2;
  };
  const rank = (path: string): number =>
    name.includes("/") && root !== undefined && key(path) === key(root)
      ? 0
      : relative !== undefined && key(path) === key(relative)
        ? 1
        : 2;
  return candidates.sort(
    (a, b) =>
      rank(a) - rank(b) || distance(a) - distance(b) || a.localeCompare(b),
  )[0];
}

const wikiCandidates = new WeakMap<readonly string[], Map<string, string[]>>();

export function resolveWikiLink(
  from: string,
  target: string,
  paths: readonly string[],
): string | undefined {
  const name = target.split("#")[0]?.trim() ?? "";
  if (
    name === "" ||
    name.split("/").some((part) => part === "." || part === "..")
  ) {
    return nearest(from, target, paths);
  }
  let index = wikiCandidates.get(paths);
  if (index === undefined) {
    index = new Map();
    for (const path of paths) {
      const parts = withoutMarkdownExtension(path).toLowerCase().split("/");
      for (let at = 0; at < parts.length; at++) {
        const key = parts.slice(at).join("/");
        const matches = index.get(key) ?? [];
        matches.push(path);
        index.set(key, matches);
      }
    }
    wikiCandidates.set(paths, index);
  }
  return nearest(
    from,
    target,
    index.get(
      withoutMarkdownExtension(name).toLowerCase().replace(/^\//, ""),
    ) ?? [],
  );
}
