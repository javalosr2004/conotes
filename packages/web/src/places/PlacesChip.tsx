import type { AgentChoice } from "@conotes/protocol";
import { useMemo, useState } from "react";
import type { ReactElement } from "react";
import { useAgents } from "../agents/useAgents";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { useTree, useWorkspace } from "../workspace/WorkspaceContext";
import { signedInUser } from "../workspace/workspaceUser";
import { PlacesEditor } from "./PlacesEditor";
import { pickerFor } from "./pickers";
import {
  chipText,
  labelOfView,
  onlyFirstNote,
  pagesAt,
  pickerUrl,
} from "./placesWhere";
import { usePlaces, useShownPlaces } from "./usePlaces";

function ChipFace({
  text,
  note = null,
}: {
  text: string;
  note?: string | null;
}): ReactElement {
  return (
    <>
      <Icon name={note === null ? "folder" : "warning"} />
      <span className="places-chip-text">{text}</span>
      {note !== null && <span className="visually-hidden">. {note}</span>}
    </>
  );
}

function LocalChip({
  chatId,
  pages,
  onlyFirst,
}: {
  chatId: string;
  pages: readonly string[];
  onlyFirst: string | null;
}): ReactElement {
  const workspace = useWorkspace();
  const scope = useMemo(
    () => ({ server: "local", workspaceId: workspace.id, chatId, pages }),
    [workspace.id, chatId, pages],
  );
  const places = usePlaces(scope);
  const [open, setOpen] = useState(false);
  const labels = places.view?.places.map(labelOfView) ?? null;
  const note = labels === null ? null : onlyFirstNote(labels, onlyFirst);
  return (
    <>
      <button
        type="button"
        className="button places-chip"
        data-missing={places.view?.places.some((place) => place.missing)}
        data-note={note !== null}
        title={note ?? "Where the agent works"}
        onClick={() => {
          setOpen(true);
        }}
      >
        <ChipFace text={labels === null ? "…" : chipText(labels)} note={note} />
      </button>
      {open && (
        <Modal
          label="Where this chat works"
          className="places-modal"
          onClose={() => {
            setOpen(false);
          }}
        >
          <div className="modal-head">
            <h2 className="modal-title">Where this chat works</h2>
            <button
              type="button"
              className="button icon"
              aria-label="Close"
              onClick={() => {
                setOpen(false);
              }}
            >
              <Icon name="close" />
            </button>
          </div>
          <div className="modal-body">
            <PlacesEditor
              places={places}
              hasPage={pages.length > 0}
              onlyFirst={onlyFirst}
            />
          </div>
        </Modal>
      )}
    </>
  );
}

function TeamChip({
  runtimeId,
  localApp,
  chatId,
  pages,
  onlyFirst,
}: {
  runtimeId: string;
  localApp: string | undefined;
  chatId: string;
  pages: readonly string[];
  onlyFirst: string | null;
}): ReactElement {
  const workspace = useWorkspace();
  const shown = useShownPlaces(workspace.client, runtimeId, chatId, pages);
  const [explained, setExplained] = useState(false);
  const picker = pickerFor(runtimeId, localApp);
  const text =
    shown === null
      ? "…"
      : shown.kind === "shown"
        ? chipText(shown.places)
        : shown.message;
  const note =
    shown?.kind === "shown" ? onlyFirstNote(shown.places, onlyFirst) : null;
  const face = <ChipFace text={text} note={note} />;
  if (picker !== null) {
    return (
      <button
        type="button"
        className="button places-chip"
        data-note={note !== null}
        title={note ?? "Choose folders on this computer"}
        onClick={() => {
          window.open(
            pickerUrl(picker, {
              server: window.location.origin,
              workspaceId: workspace.id,
              chatId,
              pages,
            }),
            "_blank",
            "noopener",
          );
        }}
      >
        {face}
      </button>
    );
  }
  return (
    <>
      <button
        type="button"
        className="button places-chip"
        data-note={note !== null}
        aria-expanded={explained}
        {...(note === null ? {} : { title: note })}
        onClick={() => {
          setExplained(!explained);
        }}
      >
        {face}
      </button>
      {explained && (
        <p className="places-elsewhere">
          Pick folders on the computer that runs your agents
        </p>
      )}
    </>
  );
}

export function PlacesChip({
  chatId,
  choice,
  pageId,
}: {
  chatId: string;
  choice: AgentChoice | null;
  pageId: string | null;
}): ReactElement | null {
  const workspace = useWorkspace();
  const runtimes = useAgents((state) => state.runtimes);
  const tree = useTree();
  const chain = pagesAt(tree, pageId).join(",");
  const pages = useMemo(() => (chain === "" ? [] : chain.split(",")), [chain]);
  const runtime = choice === null ? undefined : runtimes.get(choice.runtimeId);
  const agent = runtime?.agents.find((item) => item.id === choice?.agent);
  const onlyFirst = agent?.extraFolders === false ? agent.name : null;
  if (workspace.home !== null) {
    return <LocalChip chatId={chatId} pages={pages} onlyFirst={onlyFirst} />;
  }
  if (runtime === undefined) return null;
  const me = signedInUser(workspace);
  if (me !== null && runtime.owner !== me) {
    return (
      <span className="places-chip is-static">
        <ChipFace
          text={
            runtime.membersUnlimited
              ? `in folders set on ${runtime.name}`
              : "in this workspace"
          }
        />
      </span>
    );
  }
  return (
    <TeamChip
      runtimeId={runtime.id}
      localApp={runtime.localApp}
      chatId={chatId}
      pages={pages}
      onlyFirst={onlyFirst}
    />
  );
}
