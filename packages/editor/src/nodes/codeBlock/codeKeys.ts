import type { Command, EditorState } from "prosemirror-state";

const indentUnit = "  ";

export const languageShortcut = "Mod-Alt-l";

function codeLineStarts(state: EditorState): number[] | null {
  const { $from, $to } = state.selection;
  if (!$from.parent.type.spec.code || !$from.sameParent($to)) return null;
  const start = $from.start();
  const text = $from.parent.textContent;
  const starts: number[] = [];
  let lineStart = text.lastIndexOf("\n", $from.parentOffset - 1) + 1;
  while (lineStart <= $to.parentOffset) {
    starts.push(start + lineStart);
    const next = text.indexOf("\n", lineStart);
    if (next === -1 || next >= $to.parentOffset) break;
    lineStart = next + 1;
  }
  return starts;
}

export const indentCode: Command = (state, dispatch) => {
  const starts = codeLineStarts(state);
  if (starts === null) return false;
  if (dispatch === undefined) return true;
  if (state.selection.empty) {
    dispatch(state.tr.insertText(indentUnit).scrollIntoView());
    return true;
  }
  const tr = state.tr;
  for (const start of starts.toReversed()) tr.insertText(indentUnit, start);
  dispatch(tr.scrollIntoView());
  return true;
};

export const outdentCode: Command = (state, dispatch) => {
  const starts = codeLineStarts(state);
  if (starts === null) return false;
  const removals = starts
    .map((start) => {
      const line = state.doc.textBetween(start, start + indentUnit.length);
      const width = line.startsWith("\t")
        ? 1
        : /^ {0,2}/.exec(line)?.[0].length;
      return { start, width: width ?? 0 };
    })
    .filter((removal) => removal.width > 0);
  if (removals.length === 0) return false;
  if (dispatch === undefined) return true;
  const tr = state.tr;
  for (const { start, width } of removals.toReversed()) {
    tr.delete(start, start + width);
  }
  dispatch(tr.scrollIntoView());
  return true;
};

export const focusCodeLanguage: Command = (state, _dispatch, view) => {
  const { $from } = state.selection;
  if (view === undefined || $from.parent.type.name !== "code_block") {
    return false;
  }
  const block = view.nodeDOM($from.before());
  const input =
    block instanceof HTMLElement
      ? block.querySelector("input.code-language")
      : null;
  if (!(input instanceof HTMLInputElement)) return false;
  input.focus();
  input.select();
  return true;
};
