import type { PlaceLabel } from "@conotes/protocol";
import type { ReactElement } from "react";
import { Icon } from "../ui/icons";
import { placeNotes } from "./placesWhere";

const shownChips = 2;

export function PlaceChips({
  labels,
  onlyFirst,
  onOpen,
  onRemove,
}: {
  labels: readonly PlaceLabel[];
  onlyFirst: string | null;
  onOpen: () => void;
  onRemove: ((index: number) => void) | null;
}): ReactElement | null {
  if (labels.length === 0) return null;
  const firstFolder = labels.findIndex((label) => label.kind === "folder");
  const notes = placeNotes(labels, onlyFirst);
  const more = labels.length - shownChips;
  const hiddenNote = notes.slice(shownChips).find((note) => note !== null);
  return (
    <>
      {labels.slice(0, shownChips).map((label, index) => {
        const note = notes[index] ?? null;
        return (
          <span
            key={`${String(index)}/${label.name}`}
            className="context-chip removable-chip place-chip"
            data-note={note !== null}
          >
            <button
              type="button"
              className="chip-open"
              title={
                note ??
                (index === firstFolder
                  ? "The agent starts here"
                  : "The agent can use this too")
              }
              onClick={onOpen}
            >
              <Icon name={note === null ? label.kind : "warning"} />
              <span className="place-chip-name">{label.name}</span>
              {label.branch !== null && (
                <span className="place-branch">{label.branch}</span>
              )}
              {note !== null && (
                <span className="visually-hidden">. {note}</span>
              )}
            </button>
            {onRemove !== null && (
              <button
                type="button"
                className="chip-remove"
                aria-label={`Remove ${label.name}`}
                title="Remove"
                onClick={() => {
                  onRemove(index);
                }}
              >
                <Icon name="close" />
              </button>
            )}
          </span>
        );
      })}
      {more > 0 && (
        <button
          type="button"
          className="context-chip places-more"
          data-note={hiddenNote !== undefined}
          aria-label={`${String(more)} more`}
          title={hiddenNote ?? "See every folder and file"}
          onClick={onOpen}
        >
          +{more}
        </button>
      )}
    </>
  );
}
