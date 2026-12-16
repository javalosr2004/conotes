import type { TreeEntry } from "@conotes/protocol";
import type { IconName } from "../ui/icons";

export function entryIcon(entry: TreeEntry): IconName {
  switch (entry.kind) {
    case "page":
      return "page";
    case "artifact":
      return "artifact";
    case "file":
      return "file";
  }
}
