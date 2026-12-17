import "./entryIcon.css";
import type { ReactElement } from "react";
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
  return <Icon name={entry?.kind ?? "page"} />;
}
