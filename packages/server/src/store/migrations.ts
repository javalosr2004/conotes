import type { DatabaseSync } from "node:sqlite";
import { freeWorkspaceName } from "@conotes/protocol";
import { textOf } from "./database";

const roles = "'owner', 'editor', 'commenter', 'viewer'";
const pageRoles = "'editor', 'commenter', 'viewer'";

function renameSharedDuplicates(db: DatabaseSync): void {
  const rows = db
    .prepare(
      "SELECT id, name FROM workspaces WHERE private_to IS NULL ORDER BY created_at, id",
    )
    .all();
  const kept: string[] = ["Private"];
  for (const row of rows) {
    const name = textOf(row, "name");
    const free = freeWorkspaceName(name, kept);
    if (free !== name) {
      db.prepare("UPDATE workspaces SET name = ? WHERE id = ?").run(
        free,
        textOf(row, "id"),
      );
    }
    kept.push(free);
  }
  db.exec(
    "CREATE UNIQUE INDEX shared_workspace_names ON workspaces (lower(trim(name))) WHERE private_to IS NULL",
  );
}

export const migrations: readonly (string | ((db: DatabaseSync) => void))[] = [
  `
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    private_to TEXT UNIQUE REFERENCES users (id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE members (
    workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN (${roles})),
    PRIMARY KEY (workspace_id, user_id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX members_by_user ON members (user_id);

  CREATE TABLE grants (
    workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    page_id TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN (${pageRoles})),
    PRIMARY KEY (workspace_id, page_id, user_id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX grants_by_user ON grants (user_id);

  CREATE TABLE invitations (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN (${roles})),
    email TEXT,
    invited_by TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX invitations_by_workspace ON invitations (workspace_id);
  CREATE INDEX invitations_by_inviter ON invitations (invited_by);

  CREATE TABLE links (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    page_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN (${pageRoles})),
    created_by TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX links_by_workspace ON links (workspace_id);
  CREATE INDEX links_by_creator ON links (created_by);

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users (id) ON DELETE CASCADE,
    link_id TEXT REFERENCES links (id) ON DELETE CASCADE,
    guest_name TEXT,
    expires_at INTEGER NOT NULL,
    CHECK ((user_id IS NULL) = (link_id IS NOT NULL)),
    CHECK ((link_id IS NULL) = (guest_name IS NULL))
  ) STRICT;
  CREATE INDEX sessions_by_user ON sessions (user_id);
  CREATE INDEX sessions_by_link ON sessions (link_id);
  CREATE INDEX sessions_by_expiry ON sessions (expires_at);

  CREATE TABLE runtimes (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    owner_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    name TEXT NOT NULL,
    public_key TEXT NOT NULL,
    shared INTEGER NOT NULL DEFAULT 0 CHECK (shared IN (0, 1)),
    paired_at INTEGER NOT NULL,
    FOREIGN KEY (workspace_id, owner_id)
      REFERENCES members (workspace_id, user_id) ON DELETE CASCADE
  ) STRICT;
  CREATE INDEX runtimes_by_member ON runtimes (workspace_id, owner_id);

  CREATE TABLE preferences (
    user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    workspace_id TEXT NOT NULL REFERENCES workspaces (id) ON DELETE CASCADE,
    favorites TEXT NOT NULL DEFAULT '[]',
    PRIMARY KEY (user_id, workspace_id)
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX preferences_by_workspace ON preferences (workspace_id);

  CREATE TABLE setup (
    only INTEGER PRIMARY KEY CHECK (only = 1),
    code_hash TEXT NOT NULL
  ) STRICT;
  `,
  `
  ALTER TABLE workspaces ADD COLUMN folder_made INTEGER NOT NULL DEFAULT 0
    CHECK (folder_made IN (0, 1));
  `,
  renameSharedDuplicates,
  `
  CREATE TABLE plugin_data (
    user_id TEXT NOT NULL,
    workspace_id TEXT NOT NULL,
    plugin TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (user_id, workspace_id, plugin),
    FOREIGN KEY (workspace_id, user_id)
      REFERENCES members (workspace_id, user_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  `,
  `
  ALTER TABLE runtimes ADD COLUMN computer_hash TEXT;
  ALTER TABLE runtimes ADD COLUMN removed INTEGER NOT NULL DEFAULT 0
    CHECK (removed IN (0, 1));
  CREATE UNIQUE INDEX runtimes_by_computer
    ON runtimes (workspace_id, owner_id, computer_hash);
  `,
  `
  CREATE TABLE server_rules (
    only INTEGER PRIMARY KEY CHECK (only = 1),
    remote_agents INTEGER NOT NULL CHECK (remote_agents IN (0, 1))
  ) STRICT;
  INSERT INTO server_rules VALUES (1, 1);
  `,
];
