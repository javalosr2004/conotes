import { useState } from "react";
import type { ReactElement } from "react";
import { freeWorkspaceName } from "@conotes/protocol";
import type { HomeView } from "@conotes/protocol";
import { FormError, textOf } from "../accounts/AccountCard";
import { useFormSubmit } from "../accounts/useFormSubmit";
import { MenuButton } from "../menus/MenuButton";
import type { MenuItem } from "../menus/Menu";
import { FolderBrowser } from "./FolderBrowser";
import { joinPath, shortPath } from "./homePaths";
import { listFolders, workspaceFrom } from "./homeApi";

export function CreateWorkspace({
  view,
  firstRun,
  onCreated,
  onCancel,
}: {
  view: HomeView;
  firstRun: boolean;
  onCreated: (workspaceId: string) => void;
  onCancel: () => void;
}): ReactElement {
  const [name, setName] = useState(view.suggestedName);
  const [location, setLocation] = useState(view.defaultLocation);
  const [browsing, setBrowsing] = useState(false);
  const { busy, error, onSubmit } = useFormSubmit(async (form) => {
    const answer = await workspaceFrom("/api/home/workspaces", {
      name: textOf(form, "name").trim(),
      location,
    });
    if (!answer.ok) return answer.error.message;
    onCreated(answer.value.workspaceId);
    return null;
  });
  const short = (path: string): string => shortPath(path, view.homeFolder);
  const names = view.workspaces.map((workspace) => workspace.name);
  const free = name.trim() === "" ? name : freeWorkspaceName(name, names);
  const places: MenuItem[] = [
    {
      id: "default",
      label: `In ${short(view.defaultLocation)}`,
      checked: location === view.defaultLocation,
      onSelect: () => {
        setLocation(view.defaultLocation);
      },
    },
    ...(view.here === view.defaultLocation
      ? []
      : [
          {
            id: "here",
            label: `Here, in ${short(view.here)}`,
            checked: location === view.here,
            onSelect: () => {
              setLocation(view.here);
            },
          },
        ]),
    {
      id: "other",
      label: "Choose another folder…",
      checked: location !== view.defaultLocation && location !== view.here,
      onSelect: () => {
        setBrowsing(true);
      },
    },
  ];

  return (
    <form
      className="home-create"
      aria-label={firstRun ? "Create your first workspace" : "New workspace"}
      onSubmit={onSubmit}
    >
      <label className="field">
        <span className="field-label">Name</span>
        <input
          className="field-input"
          name="name"
          required
          maxLength={80}
          autoComplete="off"
          value={name}
          autoFocus={!firstRun}
          onChange={(event) => {
            setName(event.currentTarget.value);
          }}
        />
      </label>
      {free !== name.trim() && (
        <p className="home-name-taken" role="status">
          You already have a workspace called “{name.trim()}”.{" "}
          <button
            type="button"
            className="button home-where-change"
            onClick={() => {
              setName(free);
            }}
          >
            Name it “{free}”
          </button>
        </p>
      )}
      <div className="home-where">
        <p className="home-where-text">
          <span className="home-where-label">Saved in </span>
          <bdi className="home-where-path">
            {short(joinPath(location, name.trim() || "…"))}
          </bdi>
        </p>
        <MenuButton
          label="Change where it is saved"
          menuLabel="Where to save it"
          className="button home-where-change"
          items={places}
        >
          Change
        </MenuButton>
      </div>
      <FormError message={error} />
      <div className="home-create-actions">
        {!firstRun && (
          <button type="button" className="button" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="button primary" disabled={busy}>
          {busy
            ? "Creating…"
            : firstRun
              ? "Create your first workspace"
              : "Create workspace"}
        </button>
      </div>
      {browsing && (
        <FolderBrowser
          title="Where to save it"
          start={location === view.defaultLocation ? null : location}
          list={listFolders}
          shortcuts={[
            { label: "Home", path: view.homeFolder },
            { label: "Here", path: view.here },
          ]}
          choose="Save it here"
          onChoose={(path) => {
            setLocation(path);
            setBrowsing(false);
            return Promise.resolve(null);
          }}
          onClose={() => {
            setBrowsing(false);
          }}
        />
      )}
    </form>
  );
}
