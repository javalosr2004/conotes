import { stat } from "node:fs/promises";
import { basename, join } from "node:path";
import type { PermissionOption } from "@agentclientprotocol/sdk";
import { isMarkdownName, withoutMarkdownExtension } from "@conotes/core";
import { readCheckedFile } from "@conotes/disk";
import { mirrorFileLimit } from "@conotes/protocol";
import { canRunCommands } from "../folders/commandFiles";
import { freeName } from "../folders/freeName";
import { Explained } from "../sentErrors";
import type { PermissionAsks } from "./permissionAsks";
import { realOf, rootOf, steersAgents } from "./pathRoots";
import type { Roots } from "./pathRoots";

export interface AddFile {
  from: string;
  page: string;
  name?: string | undefined;
}

export interface AddFileRules {
  roots: Roots;
  confined: boolean;
  mayReadAnywhere: () => boolean;
  ask: (
    title: string,
    options: readonly PermissionOption[],
  ) => ReturnType<PermissionAsks["ask"]>;
  write: (path: string, bytes: Buffer) => Promise<string>;
}

const options: readonly PermissionOption[] = [
  { optionId: "allow", name: "Allow once", kind: "allow_once" },
  { optionId: "reject", name: "Reject", kind: "reject_once" },
];

async function readableSource(
  rules: AddFileRules,
  from: string,
): Promise<string> {
  const found = await rootOf(rules.roots, from);
  if (found !== null && !steersAgents(found, from)) return found.real;
  if (rules.confined) {
    throw new Explained(
      "On a shared computer you can only add files from your workspace",
    );
  }
  const real = await realOf(from);
  if (real === null) throw new Explained(`There is no file at ${from}`);
  if (rules.mayReadAnywhere()) return real;
  const title = `Copy ${real} into the workspace`.slice(0, 500);
  const answer = await rules.ask(title, options);
  if (answer.outcome === "selected" && answer.optionId === "allow") return real;
  throw new Explained("The person did not allow copying that file");
}

async function bytesOf(real: string, from: string): Promise<Buffer> {
  const info = await stat(real).catch(() => null);
  if (!info?.isFile()) throw new Explained(`There is no file at ${from}`);
  if (info.size > mirrorFileLimit) {
    throw new Explained("Files can be at most 20 MB");
  }
  return readCheckedFile(real);
}

function cleanName(given: string): string {
  return given
    .normalize("NFC")
    .replace(/[\p{Cc}\\/:*?"<>|#%]+/gu, " ")
    .trim()
    .replace(/^[.\s]+/, "");
}

async function checkPage(roots: Roots, page: string): Promise<void> {
  const found = await rootOf(roots, join(roots.workspace, page));
  if (
    !isMarkdownName(page) ||
    found === null ||
    found.place ||
    steersAgents(found, page) ||
    !(await stat(found.real).catch(() => null))?.isFile()
  ) {
    throw new Explained(`There is no page at ${page}`);
  }
}

export async function addFile(
  rules: AddFileRules,
  { from, page, name }: AddFile,
): Promise<string> {
  const { workspace } = rules.roots;
  await checkPage(rules.roots, page);
  const wanted = cleanName(name ?? basename(from));
  if (wanted === "") throw new Explained("Give the file a name");
  if (isMarkdownName(wanted)) {
    throw new Explained(
      "Markdown files are pages. Write the page in the workspace instead",
    );
  }
  if (canRunCommands(wanted)) {
    throw new Explained(`CoNotes does not add files named ${wanted}`);
  }
  const bytes = await bytesOf(await readableSource(rules, from), from);
  const folder = withoutMarkdownExtension(page);
  await checkPage(rules.roots, page);
  const free = await freeName(join(workspace, folder), wanted);
  const target = await rootOf(rules.roots, join(workspace, folder, free));
  if (target?.place !== false) {
    throw new Explained(`${folder} is outside the workspace`);
  }
  const path = await rules.write(`${folder}/${free}`, bytes);
  const added = basename(path);
  const href = [basename(folder), added]
    .map(encodeURIComponent)
    .join("/")
    .replaceAll("(", "%28")
    .replaceAll(")", "%29");
  return `Added ${path}. In ${page}, link to it as [${added}](${href}), or show a picture with ![${added}](${href}).`;
}
