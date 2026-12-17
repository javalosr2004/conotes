import { join } from "node:path";
import { placesFileSchema } from "@conotes/protocol";
import type { PlacesFile } from "@conotes/protocol";
import { writeOwnerOnly } from "../connect/connections";
import { readOwnerOnly } from "../settings/jsonFile";
import { conotesHome } from "../settings/runtimeSettings";

export class PlacesStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly home: string) {}

  private get path(): string {
    return join(conotesHome(this.home), "places.json");
  }

  async read(): Promise<PlacesFile> {
    return (
      (await readOwnerOnly(this.path, placesFileSchema)) ?? {
        servers: {},
        recent: [],
      }
    );
  }

  update<T>(
    change: (file: PlacesFile) => { file: PlacesFile; result: T },
  ): Promise<T> {
    const run = this.queue.then(async () => {
      const before = await this.read();
      const { file, result } = change(before);
      if (file !== before) {
        await writeOwnerOnly(
          this.home,
          this.path,
          placesFileSchema.parse(file),
        );
      }
      return result;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }
}
