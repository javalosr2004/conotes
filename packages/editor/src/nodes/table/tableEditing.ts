import { Plugin } from "prosemirror-state";
import { tableEditing } from "prosemirror-tables";
import { isRemote } from "../../collab/collabClient";

export function authorTableEditing(): Plugin {
  const editing = tableEditing();
  const fix = editing.spec.appendTransaction;
  return new Plugin({
    ...editing.spec,
    appendTransaction(transactions, oldState, newState) {
      if (transactions.every(isRemote)) return null;
      return fix?.call(editing, transactions, oldState, newState);
    },
  });
}
