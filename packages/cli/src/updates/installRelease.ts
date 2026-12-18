import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { npmReleaseSchema, releaseManifestSchema } from "@conotes/protocol";
import type { NpmRelease } from "@conotes/protocol";
import { appOf, releaseFolder } from "./releases";

export const npmRegistry = "https://registry.npmjs.org";
const packageName = "conotes";
const largestDownload = 200 * 1024 * 1024;

const run = promisify(execFile);

export function needsNewerNode(
  engines: string | undefined,
  node: string,
): boolean {
  if (engines === undefined) return false;
  const wanted = /^>=\s*(\d+)(?:\.(\d+))?(?:\.\d+)?$/.exec(engines.trim());
  if (wanted === null) return true;
  const [major = 0, minor = 0] = node.split(".").map(Number);
  const wantedMajor = Number(wanted[1]);
  const wantedMinor = Number(wanted[2] ?? 0);
  return major < wantedMajor || (major === wantedMajor && minor < wantedMinor);
}

export async function npmRelease(
  registry: string,
  tag: string,
): Promise<NpmRelease> {
  const response = await fetch(`${registry}/${packageName}/${tag}`, {
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new Error(
      `The npm registry answered ${String(response.status)} for ${packageName}@${tag}`,
    );
  }
  return npmReleaseSchema.parse(await response.json());
}

async function download(release: NpmRelease): Promise<Buffer> {
  const response = await fetch(release.dist.tarball, {
    signal: AbortSignal.timeout(300_000),
  });
  if (!response.ok) {
    throw new Error(
      `Downloading CoNotes ${release.version} failed with ${String(response.status)}`,
    );
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > largestDownload) {
    throw new Error(`CoNotes ${release.version} is too large to download`);
  }
  const digest = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  if (digest !== release.dist.integrity) {
    throw new Error(
      `The download of CoNotes ${release.version} does not match its checksum`,
    );
  }
  return bytes;
}

async function unpackedVersion(folder: string): Promise<string | null> {
  const text = await readFile(join(folder, "package.json"), "utf8");
  const manifest = releaseManifestSchema.safeParse(JSON.parse(text));
  return manifest.success ? manifest.data.version : null;
}

async function removeOtherReleases(
  releases: string,
  keep: readonly string[],
): Promise<void> {
  for (const name of await readdir(releases)) {
    if (keep.includes(name)) continue;
    await rm(join(releases, name), { recursive: true, force: true });
  }
}

export async function installRelease(
  release: NpmRelease,
  releases: string,
  running: string,
): Promise<void> {
  if (needsNewerNode(release.engines?.node, process.versions.node)) {
    throw new Error(
      `CoNotes ${release.version} needs a newer Node.js than this image has. Update the image instead`,
    );
  }
  const bytes = await download(release);
  await mkdir(releases, { recursive: true, mode: 0o700 });
  const partial = await mkdtemp(join(releases, ".partial-"));
  try {
    const tarball = join(partial, "release.tgz");
    await writeFile(tarball, bytes);
    await run("tar", ["-xzf", tarball, "-C", partial]);
    const unpacked = join(partial, "package");
    if ((await unpackedVersion(unpacked)) !== release.version) {
      throw new Error(`The download is not CoNotes ${release.version}`);
    }
    await access(appOf(unpacked));
    const target = releaseFolder(releases, release.version);
    await rm(target, { recursive: true, force: true });
    await rename(unpacked, target);
  } finally {
    await rm(partial, { recursive: true, force: true });
  }
  await removeOtherReleases(releases, [release.version, running]);
}
