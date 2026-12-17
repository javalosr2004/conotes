import { rename, symlink } from "node:fs/promises";
import { Worker } from "node:worker_threads";

export async function swapForLink(
  folder: string,
  target: string,
): Promise<void> {
  await rename(folder, `${folder}-aside`);
  await symlink(target, folder);
}

const swapper = `
const { renameSync, symlinkSync } = require("node:fs");
const { workerData } = require("node:worker_threads");
const { folder, target, ms } = workerData;
symlinkSync(target, folder + "-link");
const move = (from, to) => {
  try {
    renameSync(from, to);
  } catch {}
};
const end = Date.now() + ms;
while (Date.now() < end) {
  move(folder, folder + "-aside");
  move(folder + "-link", folder);
  move(folder, folder + "-link");
  move(folder + "-aside", folder);
}
`;

export async function whileSwapping(
  folder: string,
  target: string,
  work: () => Promise<unknown>,
): Promise<void> {
  const ms = 1500;
  const worker = new Worker(swapper, {
    eval: true,
    workerData: { folder, target, ms },
  });
  const exited = new Promise<void>((resolve, reject) => {
    worker.once("error", reject);
    worker.once("exit", () => {
      resolve();
    });
  });
  const end = Date.now() + ms;
  while (Date.now() < end) await work().catch(() => undefined);
  await exited;
}
