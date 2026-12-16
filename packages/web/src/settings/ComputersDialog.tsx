import "./computers.css";
import type { ReactElement } from "react";
import { useAgents } from "../agents/useAgents";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { openDialog } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { RuntimeCard } from "./RuntimeCard";

export function ComputersDialog(): ReactElement {
  const workspace = useWorkspace();
  const runtimes = useAgents((state) => state.runtimes);
  const close = (): void => {
    openDialog(workspace, null);
  };
  const sorted = [...runtimes.values()].toSorted(
    (a, b) => Number(b.local) - Number(a.local) || a.name.localeCompare(b.name),
  );
  return (
    <Modal label="Computers" className="computers" onClose={close}>
      <div className="modal-head">
        <h2 className="modal-title">Computers</h2>
        <button
          type="button"
          className="button icon"
          aria-label="Close"
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="modal-body computers-body">
        <p className="computers-intro">
          Agents run on computers you operate. A paired computer keeps a copy of
          this workspace for its agents. Turn agents on or off and choose what
          they may do without asking.
        </p>
        {sorted.length === 0 ? (
          <p className="modal-empty">
            No computer is connected. Run <code>npx conotes</code> on your
            computer, or <code>conotes connect</code> to pair one with this
            server.
          </p>
        ) : (
          sorted.map((runtime) => (
            <RuntimeCard key={runtime.id} runtime={runtime} />
          ))
        )}
      </div>
    </Modal>
  );
}
