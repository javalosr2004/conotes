import { join } from "node:path";
import { placesFileSchema } from "@conotes/protocol";
import type { PlacesFile } from "@conotes/protocol";
import { changeOwnerOnly, readOwnerOnly } from "../settings/jsonFile";
import { conotesHome } from "../settings/runtimeSettings";

function noPlaces(): PlacesFile {
  return { servers: {}, recent: [] };
}

export class PlacesStore {
  constructor(private readonly home: string) {}

  private get path(): string {
    return join(conotesHome(this.home), "places.json");
  }

  async read(): Promise<PlacesFile> {
    return (await readOwnerOnly(this.path, placesFileSchema)) ?? noPlaces();
  }

  update<T>(
    change: (file: PlacesFile) => { file: PlacesFile; result: T },
  ): Promise<T> {
    return changeOwnerOnly(this.path, placesFileSchema, (current) => {
      const before = current ?? noPlaces();
      const { file, result } = change(before);
      return {
        file: file === before ? null : placesFileSchema.parse(file),
        result,
      };
    });
  }
}
