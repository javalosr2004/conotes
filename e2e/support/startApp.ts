import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "@conotes/cli";

export interface App {
  url: string;
  folder: string;
  close: () => Promise<void>;
}

export async function startApp(fixture: string): Promise<App> {
  const temporary = await mkdtemp(join(tmpdir(), "conotes-e2e-"));
  const folder = join(temporary, fixture);
  await cp(join(import.meta.dirname, "..", "fixtures", fixture), folder, {
    recursive: true,
  });
  const server = await serve({ folder, port: 0 });
  return {
    url: server.url,
    folder,
    close: async () => {
      await server.close();
      await rm(temporary, { recursive: true, force: true });
    },
  };
}
