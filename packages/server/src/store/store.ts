import { Accounts } from "./accounts";
import { copyDatabase, openDatabase } from "./database";
import { PairedRuntimes } from "./pairedRuntimes";
import { Preferences } from "./preferences";
import { Sharing } from "./sharing";
import { Workspaces } from "./workspaces";

export interface Store {
  accounts: Accounts;
  workspaces: Workspaces;
  sharing: Sharing;
  runtimes: PairedRuntimes;
  preferences: Preferences;
  backup: (path: string) => Promise<void>;
  close: () => void;
}

export async function openStore(
  path: string,
  now: () => number = Date.now,
): Promise<Store> {
  const db = await openDatabase(path);
  return {
    accounts: new Accounts(db, now),
    workspaces: new Workspaces(db, now),
    sharing: new Sharing(db, now),
    runtimes: new PairedRuntimes(db, now),
    preferences: new Preferences(db),
    backup: (target) => copyDatabase(db, target),
    close: () => {
      db.close();
    },
  };
}
