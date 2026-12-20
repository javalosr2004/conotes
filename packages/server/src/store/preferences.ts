import type { StorageOutcome } from "../workspace/storage";
import type { DatabaseSync } from "node:sqlite";
import { favoritesFileSchema } from "@conotes/protocol";
import { textOf } from "./database";

export class Preferences {
  constructor(private readonly db: DatabaseSync) {}

  plugin(
    user: string,
    workspace: string,
    id: string,
    answer: (source: string) => StorageOutcome,
  ): StorageOutcome {
    const row = this.db
      .prepare(
        "SELECT data FROM plugin_data WHERE user_id=? AND workspace_id=? AND plugin=?",
      )
      .get(user, workspace, id);
    const source = row ? textOf(row, "data") : "{}";
    const outcome = answer(source);
    if (outcome.file !== source) {
      this.db
        .prepare("INSERT OR REPLACE INTO plugin_data VALUES(?,?,?,?)")
        .run(user, workspace, id, outcome.file);
    }
    return outcome;
  }

  erasePlugin(user: string, id: string): void {
    this.db
      .prepare("DELETE FROM plugin_data WHERE user_id=? AND plugin=?")
      .run(user, id);
  }
  favorites(userId: string, workspaceId: string): string[] {
    const row = this.db
      .prepare(
        "SELECT favorites FROM preferences WHERE user_id = ? AND workspace_id = ?",
      )
      .get(userId, workspaceId);
    if (row === undefined) return [];
    return favoritesFileSchema.parse(JSON.parse(textOf(row, "favorites")));
  }

  setFavorites(userId: string, workspaceId: string, pageIds: string[]): void {
    const favorites = JSON.stringify(favoritesFileSchema.parse(pageIds));
    this.db
      .prepare(
        `INSERT INTO preferences (user_id, workspace_id, favorites) VALUES (?, ?, ?)
         ON CONFLICT (user_id, workspace_id) DO UPDATE SET favorites = excluded.favorites`,
      )
      .run(userId, workspaceId, favorites);
  }
}
