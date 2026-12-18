import { access, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isNewerRelease, releaseVersionSchema } from "@conotes/protocol";

export interface Release {
  version: string;
  app: string;
}

const failedMarker = "failed";
const startedMarker = "started";

export function releaseFolder(releases: string, version: string): string {
  return join(releases, version);
}

export function appOf(packageFolder: string): string {
  return join(packageFolder, "dist", "app.mjs");
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

export async function hasFailed(
  releases: string,
  version: string,
): Promise<boolean> {
  return exists(join(releaseFolder(releases, version), failedMarker));
}

export async function hasStarted(
  releases: string,
  version: string,
): Promise<boolean> {
  return exists(join(releaseFolder(releases, version), startedMarker));
}

export async function markStarted(
  releases: string,
  version: string,
): Promise<void> {
  await writeFile(join(releaseFolder(releases, version), startedMarker), "");
}

export async function markFailed(
  releases: string,
  version: string,
): Promise<void> {
  await writeFile(join(releaseFolder(releases, version), failedMarker), "");
}

async function startable(releases: string, version: string): Promise<boolean> {
  const folder = releaseFolder(releases, version);
  return (await exists(appOf(folder))) && !(await hasFailed(releases, version));
}

export async function newestRelease(
  releases: string,
  image: Release,
): Promise<Release> {
  const names = await readdir(releases).catch(() => []);
  let newest = image;
  for (const name of names) {
    if (!releaseVersionSchema.safeParse(name).success) continue;
    if (!isNewerRelease(name, newest.version)) continue;
    if (!(await startable(releases, name))) continue;
    newest = { version: name, app: appOf(releaseFolder(releases, name)) };
  }
  return newest;
}
