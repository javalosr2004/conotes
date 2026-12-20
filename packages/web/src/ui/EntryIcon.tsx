import "./entryIcon.css";
import type { ReactElement } from "react";
import { isInstructionsPath, isMarkdownName } from "@conotes/core";
import type { TreeEntry } from "@conotes/protocol";
import { Icon } from "./icons";

export function PageEmoji({ icon }: { icon: string }): ReactElement {
  return (
    <span className="page-emoji" aria-hidden="true">
      {icon}
    </span>
  );
}

export function EntryIcon({
  entry,
}: {
  entry: TreeEntry | undefined;
}): ReactElement {
  if (entry?.icon !== undefined) return <PageEmoji icon={entry.icon} />;
  if (isInstructionsPath(entry?.path ?? "")) {
    return <Icon name="instructions" />;
  }
  const bareFolder = entry?.kind === "page" && !isMarkdownName(entry.path);
  return <Icon name={bareFolder ? "folder" : (entry?.kind ?? "page")} />;
}
