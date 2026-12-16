export type ViewerKind = "image" | "frame" | "text" | "none";

const images = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "svg"]);
const frames = new Set(["html", "htm"]);
const texts = new Set([
  "md",
  "txt",
  "csv",
  "tsv",
  "json",
  "jsonl",
  "yml",
  "yaml",
  "toml",
  "xml",
  "py",
  "js",
  "mjs",
  "ts",
  "tsx",
  "jsx",
  "css",
  "sh",
  "rb",
  "go",
  "rs",
  "sql",
  "log",
]);

export function viewerKind(path: string): ViewerKind {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  const extension = name.includes(".")
    ? name.slice(name.lastIndexOf(".") + 1)
    : "";
  if (images.has(extension)) return "image";
  if (frames.has(extension)) return "frame";
  if (texts.has(extension) || extension === "") return "text";
  return "none";
}
