import "./places.css";
import type {
  DefaultLevel,
  Place,
  PlacesChange,
  PlaceView,
} from "@conotes/protocol";
import { useState } from "react";
import type { ReactElement } from "react";
import { FormError } from "../accounts/AccountCard";
import { FolderBrowser } from "../home/FolderBrowser";
import { listFolders } from "../home/homeApi";
import { shortPath } from "../home/homePaths";
import { Icon } from "../ui/icons";
import { WorkingDots } from "../ui/WorkingDots";
import { labelOfView } from "./placesWhere";
import type { Places } from "./usePlaces";

const levels: { level: DefaultLevel; label: string; needsPage: boolean }[] = [
  { level: "page", label: "This page", needsPage: true },
  { level: "folder", label: "This page and pages under it", needsPage: true },
  { level: "workspace", label: "This workspace", needsPage: false },
];

const fromText = {
  chat: null,
  page: "From this page's default",
  folder: "From the default of a page above",
  workspace: "From this workspace's default",
  none: null,
};

function homeItself(path: string, home: string): string | null {
  return path === home
    ? "Open a folder inside your home folder to add it."
    : null;
}

function placeOf(view: PlaceView): Place {
  return { kind: view.kind, path: view.path };
}

function same(a: readonly Place[] | null, b: readonly Place[]): boolean {
  return (
    a !== null &&
    a.length === b.length &&
    a.every(
      (place, index) =>
        place.kind === b[index]?.kind && place.path === b[index].path,
    )
  );
}

function PlaceRow({
  place,
  home,
  first,
  onUp,
  onRemove,
}: {
  place: PlaceView;
  home: string;
  first: boolean;
  onUp: (() => void) | null;
  onRemove: () => void;
}): ReactElement {
  const { name, branch } = labelOfView(place);
  return (
    <li className="place-row" data-missing={place.missing}>
      <Icon name={place.kind} />
      <span className="place-text">
        <span className="place-name">
          {name}
          {branch !== null && <span className="place-branch">{branch}</span>}
          {first && <span className="place-tag">Starts here</span>}
          {place.missing && <span className="place-tag is-gone">Gone</span>}
        </span>
        <bdi className="place-path">{shortPath(place.path, home)}</bdi>
      </span>
      {onUp !== null && (
        <button
          type="button"
          className="button icon"
          aria-label={`Move ${name} up`}
          title="Move up"
          onClick={onUp}
        >
          <Icon name="up" />
        </button>
      )}
      <button
        type="button"
        className="button icon"
        aria-label={`Remove ${name}`}
        title="Remove"
        onClick={onRemove}
      >
        <Icon name="close" />
      </button>
    </li>
  );
}

export function PlacesEditor({
  places,
  hasPage,
  onlyFirst,
}: {
  places: Places;
  hasPage: boolean;
  onlyFirst: string | null;
}): ReactElement {
  const [adding, setAdding] = useState<"folder" | "file" | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const { view, problem, madeDefault, apply } = places;
  if (view === null) {
    return (
      <div className="places-editor places-loading">
        {problem === null ? <WorkingDots /> : <FormError message={problem} />}
      </div>
    );
  }
  const list = view.places.map(placeOf);
  const change = (next: PlacesChange): void => {
    void apply(next).then(setFailed);
  };
  const setList = (next: Place[]): void => {
    change({ kind: "chat", places: next });
  };
  const withPlace = (place: Place): PlacesChange => ({
    kind: "chat",
    places: [...list.filter((item) => item.path !== place.path), place],
  });
  const recent = view.recent.filter(
    (item) => !list.some((place) => place.path === item.path),
  );
  const folders = list.filter((place) => place.kind === "folder").length;
  const firstFolder = list.findIndex((place) => place.kind === "folder");
  const from = fromText[view.from];

  return (
    <div className="places-editor">
      {list.length === 0 ? (
        <p className="places-empty">Agents work in this workspace’s folder.</p>
      ) : (
        <ol className="places-list" aria-label="Folders and files">
          {view.places.map((place, index) => (
            <PlaceRow
              key={place.path}
              place={place}
              home={view.home}
              first={index === firstFolder}
              onUp={
                index === 0
                  ? null
                  : () => {
                      const next = [...list];
                      next.splice(index - 1, 0, ...next.splice(index, 1));
                      setList(next);
                    }
              }
              onRemove={() => {
                setList(list.filter((_place, at) => at !== index));
              }}
            />
          ))}
        </ol>
      )}
      {from !== null && <p className="places-from">{from}</p>}
      {onlyFirst !== null && folders > 1 && (
        <p className="places-note">
          <Icon name="warning" />
          {onlyFirst} can only work in the first folder.
        </p>
      )}
      <div className="places-add">
        <button
          type="button"
          className="button"
          onClick={() => {
            setAdding("folder");
          }}
        >
          <Icon name="folder" />
          Add folder…
        </button>
        <button
          type="button"
          className="button"
          onClick={() => {
            setAdding("file");
          }}
        >
          <Icon name="file" />
          Add file…
        </button>
      </div>
      {recent.length > 0 && (
        <section className="places-recent" aria-label="Recent">
          <h3 className="places-heading">Recent</h3>
          <ul>
            {recent.map((item) => {
              const { name, branch } = labelOfView(item);
              return (
                <li key={item.path}>
                  <button
                    type="button"
                    className="button places-chip"
                    aria-label={`Add ${name}`}
                    title={shortPath(item.path, view.home)}
                    onClick={() => {
                      change(withPlace(placeOf(item)));
                    }}
                  >
                    <Icon name="plus" />
                    {name}
                    {branch !== null && (
                      <span className="place-branch">{branch}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <fieldset className="places-defaults">
        <legend className="places-heading">Use for new chats on</legend>
        {levels
          .filter((item) => hasPage || !item.needsPage)
          .map((item) => (
            <label key={item.level} className="places-default">
              <input
                type="checkbox"
                checked={
                  list.length > 0 && same(view.defaults[item.level], list)
                }
                disabled={list.length === 0}
                onChange={(event) => {
                  change({
                    kind: "default",
                    level: item.level,
                    places: event.currentTarget.checked
                      ? list
                      : item.level === "workspace"
                        ? []
                        : null,
                  });
                }}
              />
              {item.label}
            </label>
          ))}
      </fieldset>
      {madeDefault && (
        <div className="places-made" role="status">
          <span>New chats in this workspace start here too.</span>
          <button
            type="button"
            className="button"
            onClick={() => {
              change({ kind: "default", level: "workspace", places: [] });
            }}
          >
            Undo
          </button>
        </div>
      )}
      <FormError message={failed ?? problem} />
      {adding !== null && (
        <FolderBrowser
          title={adding === "folder" ? "Add a folder" : "Add a file"}
          start={null}
          list={listFolders}
          shortcuts={[{ label: "Home", path: view.home }]}
          choose="Add this folder"
          files={adding === "file"}
          refuse={homeItself}
          onChoose={async (path) => {
            const refused = await apply(withPlace({ kind: adding, path }));
            if (refused === null) {
              setFailed(null);
              setAdding(null);
            }
            return refused;
          }}
          onClose={() => {
            setAdding(null);
          }}
        />
      )}
    </div>
  );
}
