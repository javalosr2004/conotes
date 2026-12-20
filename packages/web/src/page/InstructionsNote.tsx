import type { ReactElement } from "react";
import { isInstructionsPath } from "@conotes/core";
import type { TreeEntry } from "@conotes/protocol";
import { parentOf } from "../workspace/pageTree";
import { useTree } from "../workspace/WorkspaceContext";

export function InstructionsNote({
  entry,
}: {
  entry: TreeEntry;
}): ReactElement | null {
  const parent = parentOf(useTree(), entry.path);
  if (!isInstructionsPath(entry.path)) return null;
  return (
    <p className="page-instructions">
      {parent === null
        ? "Agents follow this in every chat here."
        : `Agents follow this for every page in ${parent.title}.`}
    </p>
  );
}
