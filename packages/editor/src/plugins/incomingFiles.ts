import { Plugin, TextSelection } from "prosemirror-state";
import { dropPoint } from "prosemirror-transform";
import { setLink } from "../commands/marks";

function copiedFiles(data: DataTransfer | null): File[] {
  const files = [...(data?.files ?? [])];
  const names = new Set(files.map((file) => file.name));
  const lines = (data?.getData("text/plain") ?? "").split(/\r?\n/);
  return lines.every((line) => line.trim() === "" || names.has(line.trim()))
    ? files
    : [];
}

function copiedAddress(data: DataTransfer | null): string | null {
  const text = (data?.getData("text/plain") ?? "").trim();
  return /^https?:\/\/\S+$/i.test(text) ? text : null;
}

export function incomingFilesPlugin(
  take: (files: readonly File[]) => boolean,
): Plugin {
  return new Plugin({
    props: {
      handlePaste(view, event) {
        const { state } = view;
        const { selection } = state;
        const address = copiedAddress(event.clipboardData);
        if (
          address !== null &&
          selection instanceof TextSelection &&
          !selection.empty &&
          selection.$from.sameParent(selection.$to) &&
          !selection.$from.parent.type.spec.code
        ) {
          return setLink(address)(state, (tr) => {
            view.dispatch(tr);
          });
        }
        const files = copiedFiles(event.clipboardData);
        return files.length > 0 && take(files);
      },
      handleDrop(view, event, slice) {
        const files = [...(event.dataTransfer?.files ?? [])];
        if (files.length === 0 || view.dragging !== null) return false;
        const at = view.posAtCoords({
          left: event.clientX,
          top: event.clientY,
        });
        if (at !== null) {
          const { doc, tr } = view.state;
          const near = dropPoint(doc, at.pos, slice) ?? at.pos;
          view.dispatch(tr.setSelection(TextSelection.near(doc.resolve(near))));
        }
        return take(files);
      },
    },
  });
}
