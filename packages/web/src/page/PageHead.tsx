import "./pageHead.css";
import { useCallback, useState } from "react";
import type { ReactElement } from "react";
import type { TreeEntry } from "@conotes/protocol";
import { Icon } from "../ui/icons";
import { setPageIcon } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { Breadcrumbs } from "./Breadcrumbs";
import { IconPicker } from "./IconPicker";

export function PageHead({
  entry,
  editable,
}: {
  entry: TreeEntry;
  editable: boolean;
}): ReactElement {
  const workspace = useWorkspace();
  const [picking, setPicking] = useState<HTMLElement | null>(null);
  const stopPicking = useCallback(() => {
    setPicking(null);
  }, []);
  const icon = entry.icon ?? null;
  return (
    <>
      <div className="page-head">
        <Breadcrumbs entry={entry} />
        {editable && icon === null && (
          <button
            type="button"
            className="button page-icon-add"
            aria-expanded={picking !== null}
            aria-haspopup="dialog"
            onClick={(event) => {
              setPicking(event.currentTarget);
            }}
          >
            <Icon name="smile" />
            Add icon
          </button>
        )}
      </div>
      {icon !== null &&
        (editable ? (
          <button
            type="button"
            className="page-icon"
            aria-label={`Change icon ${icon}`}
            title="Change icon"
            aria-expanded={picking !== null}
            aria-haspopup="dialog"
            onClick={(event) => {
              setPicking(event.currentTarget);
            }}
          >
            {icon}
          </button>
        ) : (
          <span className="page-icon" role="img" aria-label={`Icon ${icon}`}>
            {icon}
          </span>
        ))}
      {picking !== null && (
        <IconPicker
          anchor={picking}
          current={icon}
          onPick={(chosen) => {
            setPageIcon(workspace, entry, chosen);
          }}
          onClose={stopPicking}
        />
      )}
    </>
  );
}
