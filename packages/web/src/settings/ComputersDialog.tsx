import "./computers.css";
import type { ReactElement } from "react";
import { useAgents } from "../agents/useAgents";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { openDialog } from "../workspace/actions";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { signedInUser } from "../workspace/workspaceUser";
import { RuntimeCard } from "./RuntimeCard";

export function ComputersDialog({
  signIn,
}: {
  signIn: { runtimeId: string; agent: string } | null;
}): ReactElement {
  const workspace = useWorkspace();
  const runtimes = useAgents((state) => state.runtimes);
  const close = (): void => {
    openDialog(workspace, null);
  };
  const me = signedInUser(workspace);
  const here = [...runtimes.values()].some((runtime) => runtime.onlyHere);
  const sorted = [...runtimes.values()]
    .filter((runtime) => !here || runtime.onlyHere)
    .toSorted(
      (a, b) =>
        Number(b.local) - Number(a.local) || a.name.localeCompare(b.name),
    );
  const mine = sorted.filter((runtime) => me === null || runtime.owner === me);
  const shared = sorted.filter((runtime) => !mine.includes(runtime));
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
          Agents run on your computers. Choose which ones to use here.
        </p>
        {mine.length === 0 ? (
          <p className="modal-empty">
            {shared.length === 0
              ? "No computer is connected. "
              : "You have not connected a computer of your own. "}
            On yours, run <code>npx conotes</code>, choose{" "}
            <strong>Join a team server</strong> and paste{" "}
            <code>{window.location.origin}</code>.
          </p>
        ) : (
          mine.map((runtime) => (
            <RuntimeCard
              key={runtime.id}
              runtime={runtime}
              alone={mine.length === 1}
              signingIn={signIn?.runtimeId === runtime.id ? signIn.agent : null}
            />
          ))
        )}
        {shared.length > 0 && (
          <section aria-labelledby="shared-computers">
            <h3 id="shared-computers" className="runtime-label">
              Shared with you
            </h3>
            <ul className="shared-computers">
              {shared.map((runtime) => (
                <li key={runtime.id} className="shared-computer">
                  <span
                    className="runtime-dot"
                    data-online={runtime.online}
                    aria-hidden="true"
                  />
                  <span className="runtime-name">{runtime.name}</span>
                  <span className="runtime-meta">
                    {runtime.online ? "Online" : "Offline"} ·{" "}
                    {runtime.agents
                      .filter(
                        (agent) =>
                          agent.state !== "off" &&
                          agent.state !== "not-installed",
                      )
                      .map((agent) => agent.name)
                      .join(", ") || "No agents turned on"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Modal>
  );
}
