import type { Place, PlacesChange } from "@conotes/protocol";
import type { ReactElement } from "react";
import { FolderBrowser } from "../home/FolderBrowser";
import { listFolders } from "../home/homeApi";

export function withPlace(list: readonly Place[], place: Place): PlacesChange {
  return {
    kind: "chat",
    places: [...list.filter((item) => item.path !== place.path), place],
  };
}

function homeItself(path: string, home: string): string | null {
  return path === home
    ? "Open a folder inside your home folder to add it."
    : null;
}

export function AddPlace({
  kind,
  home,
  list,
  apply,
  onClose,
}: {
  kind: Place["kind"];
  home: string;
  list: readonly Place[];
  apply: (change: PlacesChange) => Promise<string | null>;
  onClose: () => void;
}): ReactElement {
  return (
    <FolderBrowser
      title={kind === "folder" ? "Add a folder" : "Add a file"}
      start={null}
      list={listFolders}
      shortcuts={[{ label: "Home", path: home }]}
      choose="Add this folder"
      files={kind === "file"}
      refuse={homeItself}
      onChoose={async (path) => {
        const refused = await apply(withPlace(list, { kind, path }));
        if (refused === null) onClose();
        return refused;
      }}
      onClose={onClose}
    />
  );
}
