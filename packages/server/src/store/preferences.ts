import type { DatabaseSync } from "node:sqlite";
import { favoritesFileSchema } from "@conotes/protocol";
import { textOf } from "./database";

export class Preferences {
  constructor(private readonly db: DatabaseSync) {}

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
