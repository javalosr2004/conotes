import type { AgentChoice } from "@conotes/protocol";
import { useMemo, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { FormError } from "../accounts/AccountCard";
import { useAgents } from "../agents/useAgents";
import { shortPath } from "../home/homePaths";
import type { MenuItem } from "../menus/Menu";
import { MenuButton } from "../menus/MenuButton";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { useTree, useWorkspace } from "../workspace/WorkspaceContext";
import { signedInUser } from "../workspace/workspaceUser";
import { AddPlace, withPlace } from "./AddPlace";
import { PlaceChips } from "./PlaceChips";
import { PlacesEditor } from "./PlacesEditor";
import { pickerFor } from "./pickers";
import { labelOfView, pagesAt, pickerUrl, placeOf } from "./placesWhere";
import { usePlaces, useShownPlaces } from "./usePlaces";

export interface PlacesParts {
  linked: ReactNode;
  add: ReactNode;
}

type Render = (parts: PlacesParts) => ReactElement;

function PlacesModal({
  onClose,
  children,
}: {
  onClose: () => void;
  children: ReactNode;
}): ReactElement {
  return (
    <Modal
      label="Where this chat works"
      className="places-modal"
      onClose={onClose}
    >
      <div className="modal-head">
        <h2 className="modal-title">Where this chat works</h2>
        <button
          type="button"
          className="button icon"
          aria-label="Close"
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="modal-body">{children}</div>
    </Modal>
  );
}

function LocalPlaces({
  chatId,
  pages,
  onlyFirst,
  children,
}: {
  chatId: string;
  pages: readonly string[];
  onlyFirst: string | null;
  children: Render;
}): ReactElement {
  const workspace = useWorkspace();
  const scope = useMemo(
    () => ({ server: "local", workspaceId: workspace.id, chatId, pages }),
    [workspace.id, chatId, pages],
  );
  const places = usePlaces(scope);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState<"folder" | "file" | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const { view } = places;
  if (view === null) return children({ linked: null, add: null });
  const list = view.places.map(placeOf);
  const change = (next: Parameters<typeof places.apply>[0]): void => {
    void places.apply(next).then(setFailed);
  };
  const recent: MenuItem[] = view.recent
    .filter((item) => !list.some((place) => place.path === item.path))
    .map((item) => {
      const { name, branch } = labelOfView(item);
      return {
        id: `recent/${item.path}`,
        label: branch === null ? name : `${name} · ${branch}`,
        detail: shortPath(item.path, view.home),
        icon: item.kind,
        section: "Recent",
        onSelect: () => {
          change(withPlace(list, placeOf(item)));
        },
      };
    });
  const quiet =
    list.length === 0 && !(places.madeDefault && !open) && failed === null;
  const linked = quiet ? null : (
    <>
      <PlaceChips
        labels={view.places.map(labelOfView)}
        onlyFirst={onlyFirst}
        onOpen={() => {
          setOpen(true);
        }}
        onRemove={(index) => {
          change({
            kind: "chat",
            places: list.filter((_place, at) => at !== index),
          });
        }}
      />
      {places.madeDefault && !open && (
        <span className="places-made-inline" role="status">
          Also for new chats here
          <button
            type="button"
            className="button"
            onClick={() => {
              change({ kind: "default", level: "workspace", places: [] });
            }}
          >
            Undo
          </button>
        </span>
      )}
      <FormError message={failed} />
    </>
  );
  const add = (
    <>
      <button
        type="button"
        className="button icon"
        aria-label="Add a file"
        title="Add a file"
        onClick={() => {
          setAdding("file");
        }}
      >
        <Icon name="attach" />
      </button>
      <MenuButton
        label="Add a folder"
        className="button icon"
        placement="top-start"
        items={[
          {
            id: "browse",
            label: "Choose a folder…",
            icon: "folder",
            onSelect: () => {
              setAdding("folder");
            },
          },
          {
            id: "where",
            label: "Where this chat works…",
            icon: "list",
            onSelect: () => {
              setOpen(true);
            },
          },
          ...recent,
        ]}
      >
        <Icon name="folder" />
      </MenuButton>
      {adding !== null && (
        <AddPlace
          kind={adding}
          home={view.home}
          list={list}
          apply={places.apply}
          onClose={() => {
            setFailed(null);
            setAdding(null);
          }}
        />
      )}
      {open && (
        <PlacesModal
          onClose={() => {
            setOpen(false);
          }}
        >
          <PlacesEditor
            places={places}
            hasPage={pages.length > 0}
            onlyFirst={onlyFirst}
          />
        </PlacesModal>
      )}
    </>
  );
  return children({ linked, add });
}

function TeamPlaces({
  runtimeId,
  localApp,
  chatId,
  pages,
  onlyFirst,
  children,
}: {
  runtimeId: string;
  localApp: string | undefined;
  chatId: string;
  pages: readonly string[];
  onlyFirst: string | null;
  children: Render;
}): ReactElement {
  const workspace = useWorkspace();
  const shown = useShownPlaces(workspace.client, runtimeId, chatId, pages);
  const [explained, setExplained] = useState(false);
  const picker = pickerFor(runtimeId, localApp);
  const pick = (): void => {
    if (picker === null) {
      setExplained(!explained);
      return;
    }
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
  };
  const quiet =
    !explained &&
    (shown === null || (shown.kind === "shown" && shown.places.length === 0));
  const linked = quiet ? null : (
    <>
      {shown?.kind === "shown" && (
        <PlaceChips
          labels={shown.places}
          onlyFirst={onlyFirst}
          onOpen={pick}
          onRemove={null}
        />
      )}
      {shown?.kind === "failed" && (
        <span className="places-message">{shown.message}</span>
      )}
      {explained && (
        <span className="places-message">
          Pick folders on the computer that runs your agents
        </span>
      )}
    </>
  );
  const add = (
    <button
      type="button"
      className="button icon"
      aria-label="Choose folders"
      aria-expanded={picker === null ? explained : undefined}
      title={
        picker === null ? "Choose folders" : "Choose folders on this computer"
      }
      onClick={pick}
    >
      <Icon name="folder" />
    </button>
  );
  return children({ linked, add });
}

export function ComposerPlaces({
  chatId,
  choice,
  pageId,
  children,
}: {
  chatId: string;
  choice: AgentChoice | null;
  pageId: string | null;
  children: Render;
}): ReactElement {
  const workspace = useWorkspace();
  const runtimes = useAgents((state) => state.runtimes);
  const tree = useTree();
  const chain = pagesAt(tree, pageId).join(",");
  const pages = useMemo(() => (chain === "" ? [] : chain.split(",")), [chain]);
  const runtime = choice === null ? undefined : runtimes.get(choice.runtimeId);
  const agent = runtime?.agents.find((item) => item.id === choice?.agent);
  const onlyFirst = agent?.extraFolders === false ? agent.name : null;
  if (workspace.home !== null) {
    return (
      <LocalPlaces chatId={chatId} pages={pages} onlyFirst={onlyFirst}>
        {children}
      </LocalPlaces>
    );
  }
  if (runtime === undefined) return children({ linked: null, add: null });
  const me = signedInUser(workspace);
  if (me !== null && runtime.owner !== me) {
    const where = runtime.membersUnlimited
      ? `In folders set on ${runtime.name}`
      : "In this workspace";
    return children({
      linked: (
        <span className="context-chip is-static">
          <Icon name="folder" />
          {where}
        </span>
      ),
      add: null,
    });
  }
  return (
    <TeamPlaces
      runtimeId={runtime.id}
      localApp={runtime.localApp}
      chatId={chatId}
      pages={pages}
      onlyFirst={onlyFirst}
    >
      {children}
    </TeamPlaces>
  );
}
