import type { NpmRelease } from "@conotes/protocol";
import type { ServerUpdates } from "@conotes/server";
import {
  installRelease,
  needsNewerNode,
  npmRegistry,
  npmRelease,
} from "./installRelease";
import { hasFailed } from "./releases";

const lookUpEvery = 10 * 60_000;

export interface Releases {
  folder: string;
  running: string;
}

export function releaseUpdates(
  releases: Releases,
  restart: () => void,
  registry = npmRegistry,
): ServerUpdates {
  let lookup: { at: number; release: Promise<NpmRelease> } | null = null;
  const latestOnNpm = (fresh: boolean): Promise<NpmRelease> => {
    if (fresh || lookup === null || Date.now() - lookup.at > lookUpEvery) {
      const release = npmRelease(registry, "latest");
      const started = { at: Date.now(), release };
      lookup = started;
      release.catch(() => {
        if (lookup === started) lookup = null;
      });
    }
    return lookup.release;
  };
  return {
    running: releases.running,
    latest: async (fresh) => {
      const release = await latestOnNpm(fresh);
      return {
        version: release.version,
        needsImage: needsNewerNode(
          release.engines?.node,
          process.versions.node,
        ),
        failed: await hasFailed(releases.folder, release.version),
      };
    },
    install: async (version) => {
      await installRelease(
        await npmRelease(registry, version),
        releases.folder,
        releases.running,
      );
    },
    restart,
  };
}
