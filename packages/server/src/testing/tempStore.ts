import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import { openStore, type Store } from "../store/store";

export interface TempStore {
  store: Store;
  folder: string;
  path: string;
  clock: { time: number };
}

export async function openTempStore(): Promise<TempStore> {
  const folder = await mkdtemp(join(tmpdir(), "conotes-store-"));
  const path = join(folder, "conotes.db");
  const clock = { time: Date.UTC(2026, 11, 16) };
  const store = await openStore(path, () => clock.time);
  after(async () => {
    store.close();
    await rm(folder, { recursive: true, force: true });
  });
  return { store, folder, path, clock };
}

export const ana = {
  name: "Ana",
  email: "Ana@Example.com",
  passwordHash: "scrypt$ana",
};

export const ben = {
  name: "Ben",
  email: "ben@example.com",
  passwordHash: "scrypt$ben",
};
