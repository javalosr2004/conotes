import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const scriptKinds = {
  ".ts": ts.ScriptKind.TS,
  ".tsx": ts.ScriptKind.TSX,
  ".js": ts.ScriptKind.JS,
  ".mjs": ts.ScriptKind.JS,
};

const allowedMarkdown = ["ARCHITECTURE.md", "HANDOFF.md"];
const markdownContentFolders = ["e2e/fixtures/", "bench/fixtures/"];
const markdownExtensions = [".md", ".markdown", ".mdx"];
const forbiddenNames = ["agents.md", "claude.md", "readme.md"];

function lowerExtension(path) {
  return extname(path).toLowerCase();
}

export function scriptCommentLines(text, extension) {
  const kind = scriptKinds[extension];
  const source = ts.createSourceFile(
    `file${extension}`,
    text,
    ts.ScriptTarget.Latest,
    false,
    kind,
  );
  const starts = new Set();
  const jsxText = [];
  const visitToken = (token) => {
    if (token.kind === ts.SyntaxKind.JsxText) {
      jsxText.push([token.pos, token.end]);
      return;
    }
    const ranges = [
      ...(ts.getLeadingCommentRanges(text, token.pos) ?? []),
      ...(ts.getTrailingCommentRanges(text, token.end) ?? []),
    ];
    for (const range of ranges) starts.add(range.pos);
  };
  const visit = (node) => {
    const children = node.getChildren(source);
    if (children.length === 0) {
      visitToken(node);
      return;
    }
    for (const child of children) visit(child);
  };
  visit(source);
  visitToken(source.endOfFileToken);
  return [...starts]
    .filter((pos) => !jsxText.some(([from, to]) => pos >= from && pos < to))
    .sort((a, b) => a - b)
    .map((pos) => source.getLineAndCharacterOfPosition(pos).line + 1);
}

function lineOf(text, index) {
  let line = 1;
  for (let i = 0; i < index; i += 1) if (text[i] === "\n") line += 1;
  return line;
}

export function cssCommentLines(text) {
  const lines = [];
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    if (char === '"' || char === "'") {
      i += 1;
      while (i < text.length && text[i] !== char && text[i] !== "\n") {
        i += text[i] === "\\" ? 2 : 1;
      }
      i += 1;
    } else if (char === "\\") {
      i += 2;
    } else if (char === "/" && text[i + 1] === "*") {
      lines.push(lineOf(text, i));
      const end = text.indexOf("*/", i + 2);
      i = end === -1 ? text.length : end + 2;
    } else if (/^url\(\s*[^'"\s]/i.test(text.slice(i, i + 6))) {
      const end = text.indexOf(")", i);
      i = end === -1 ? text.length : end + 1;
    } else {
      i += 1;
    }
  }
  return lines;
}

function rawTextEnd(text, from, tagName) {
  const match = new RegExp(`</${tagName}\\s*>`, "i").exec(text.slice(from));
  return match ? from + match.index : text.length;
}

export function htmlCommentLines(text) {
  const lines = [];
  let i = 0;
  while (i < text.length) {
    if (text.startsWith("<!--", i)) {
      lines.push(lineOf(text, i));
      const end = text.indexOf("-->", i + 4);
      i = end === -1 ? text.length : end + 3;
      continue;
    }
    if (!/^<[a-zA-Z/!]/.test(text.slice(i, i + 2))) {
      i += 1;
      continue;
    }
    const tag = /^<([a-zA-Z][a-zA-Z0-9-]*)/.exec(text.slice(i));
    let quote = null;
    i += 1;
    while (i < text.length && (quote !== null || text[i] !== ">")) {
      if (quote !== null && text[i] === quote) quote = null;
      else if (quote === null && (text[i] === '"' || text[i] === "'")) {
        quote = text[i];
      }
      i += 1;
    }
    i += 1;
    const name = tag?.[1]?.toLowerCase();
    if (name === "script" || name === "style") {
      const end = rawTextEnd(text, i, name);
      const body = text.slice(i, end);
      const offset = lineOf(text, i) - 1;
      const inner =
        name === "style"
          ? cssCommentLines(body)
          : scriptCommentLines(body, ".js");
      for (const line of inner) lines.push(line + offset);
      i = end;
    }
  }
  return lines;
}

function indentOf(line) {
  return line.length - line.trimStart().length;
}

export function yamlCommentLines(text) {
  const lines = [];
  let blockIndent = null;
  text.split("\n").forEach((line, index) => {
    if (blockIndent !== null) {
      if (line.trim() === "" || indentOf(line) > blockIndent) return;
      blockIndent = null;
    }
    let quote = null;
    for (let i = 0; i < line.length; i += 1) {
      const char = line[i];
      if (quote === '"' && char === "\\") i += 1;
      else if (quote !== null && char === quote) {
        if (quote === "'" && line[i + 1] === "'") i += 1;
        else quote = null;
      } else if (quote === null && (char === '"' || char === "'")) {
        const before = line.slice(0, i).trimEnd();
        if (before === "" || /[:\-[{,?]$/.test(before)) quote = char;
      } else if (
        quote === null &&
        char === "#" &&
        (i === 0 || /\s/.test(line[i - 1]))
      ) {
        lines.push(index + 1);
        return;
      }
    }
    if (quote === null && /(^|[\s:-])[|>][+-]?[0-9]?\s*$/.test(line)) {
      blockIndent = indentOf(line);
    }
  });
  return lines;
}

export function commentLines(path, text) {
  const extension = lowerExtension(path);
  if (extension in scriptKinds) return scriptCommentLines(text, extension);
  if (extension === ".css") return cssCommentLines(text);
  if (extension === ".html") return htmlCommentLines(text);
  if (extension === ".yml" || extension === ".yaml") {
    return yamlCommentLines(text);
  }
  return [];
}

export function lineLimit(path) {
  const extension = lowerExtension(path);
  if (path.includes("/fixtures/") || path.endsWith(".d.ts")) return null;
  if (extension === ".css") return 800;
  if (!(extension in scriptKinds)) return null;
  if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(path)) return 800;
  if (path.startsWith("e2e/journeys/")) return 800;
  return 500;
}

export function markdownAllowed(path) {
  if (allowedMarkdown.includes(path)) return true;
  return markdownContentFolders.some((folder) => path.startsWith(folder));
}

function hotBenchmarkPath(path) {
  const name = basename(path).replace(/\.hot\.ts$/, "");
  return `bench/${name}.bench.ts`;
}

export function fileProblems(path, text, exists) {
  const problems = [];
  const name = basename(path);
  if (forbiddenNames.includes(name.toLowerCase()) && !markdownAllowed(path)) {
    problems.push(`${path}: ${name} is not allowed, put reasoning in commits`);
  } else if (
    markdownExtensions.includes(lowerExtension(path)) &&
    !markdownAllowed(path)
  ) {
    problems.push(
      `${path}: Markdown is only allowed for ${allowedMarkdown.join(" and ")} and fixtures`,
    );
  }
  for (const line of commentLines(path, text)) {
    problems.push(`${path}:${line}: comments are not allowed`);
  }
  const limit = lineLimit(path);
  const count = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
  if (limit !== null && count > limit) {
    problems.push(`${path}: ${count} lines, the limit is ${limit}`);
  }
  if (path.endsWith(".hot.ts") && !exists(hotBenchmarkPath(path))) {
    problems.push(`${path}: needs a benchmark at ${hotBenchmarkPath(path)}`);
  }
  return problems;
}

export function repositoryFiles(root) {
  const output = execFileSync(
    "git",
    ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
    { cwd: root, encoding: "utf8" },
  );
  return output
    .split("\0")
    .filter((path) => path !== "" && existsSync(join(root, path)));
}

export function repositoryProblems(root) {
  const textExtensions = new Set([
    ...Object.keys(scriptKinds),
    ".css",
    ".html",
    ".yml",
    ".yaml",
  ]);
  const files = repositoryFiles(root);
  const tracked = new Set(files);
  return files.flatMap((path) => {
    const read = textExtensions.has(lowerExtension(path));
    const text = read ? readFileSync(join(root, path), "utf8") : "";
    return fileProblems(path, text, (candidate) => tracked.has(candidate));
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
