import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const allowedMarkdown = ["ARCHITECTURE.md", "HANDOFF.md", "README.md"];
const markdownContentFolders = ["e2e/fixtures/", "bench/fixtures/"];
const markdownExtensions = [".md", ".markdown", ".mdx"];
const implementationExtensions = [".ts", ".tsx", ".js", ".mjs"];

function lowerExtension(path) {
  return extname(path).toLowerCase();
}

export function cssCommentLines(text) {
  const lines = [];
  let line = 1;
  let quote = null;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === "\n") line += 1;
    if (quote !== null) {
      if (char === "\\") i += 1;
      else if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "/" && text[i + 1] === "*") {
      lines.push(line);
      const end = text.indexOf("*/", i + 2);
      const stop = end === -1 ? text.length : end + 2;
      line += text.slice(i, stop).split("\n").length - 1;
      i = stop - 1;
    }
  }
  return lines;
}

export function markdownAllowed(path) {
  if (allowedMarkdown.includes(path)) return true;
  return markdownContentFolders.some((folder) => path.startsWith(folder));
}

export function lineLimit(path) {
  const extension = lowerExtension(path);
  if (path.includes("/fixtures/") || path.endsWith(".d.ts")) return null;
  if (extension === ".css") return 800;
  if (!implementationExtensions.includes(extension)) return null;
  if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(path)) return 800;
  if (path.startsWith("e2e/journeys/")) return 800;
  return 500;
}

export function fileProblems(path, text) {
  const problems = [];
  const extension = lowerExtension(path);
  if (markdownExtensions.includes(extension) && !markdownAllowed(path)) {
    problems.push(
      `${path}: ${basename(path)} is not allowed; Markdown is only ${allowedMarkdown.join(" and ")} and fixtures`,
    );
  }
  if (extension === ".css") {
    for (const line of cssCommentLines(text)) {
      problems.push(`${path}:${line}: comments are not allowed`);
    }
  }
  const limit = lineLimit(path);
  const count = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
  if (limit !== null && count > limit) {
    problems.push(`${path}: ${count} lines, the limit is ${limit}`);
  }
  return problems;
}

export function repositoryProblems(root) {
  const listed = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
    { cwd: root, encoding: "utf8" },
  );
  const readable = [...implementationExtensions, ".css"];
  return listed
    .split("\0")
    .filter((path) => path !== "" && existsSync(join(root, path)))
    .flatMap((path) => {
      const read = readable.includes(lowerExtension(path));
      const text = read ? readFileSync(join(root, path), "utf8") : "";
      return fileProblems(path, text);
    });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const problems = repositoryProblems(root);
  for (const problem of problems) console.error(problem);
  if (problems.length > 0) {
    console.error(`rules: ${problems.length} problem(s)`);
    process.exit(1);
  }
  console.log("rules: ok");
}
