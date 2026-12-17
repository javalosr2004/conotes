import "./find.css";
import "../menus/menu.css";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactElement } from "react";
import { useMayAddJobs } from "../jobs/useJobs";
import { stepIndex } from "../menus/menuNavigation";
import { useSlidingHighlight } from "../menus/useSlidingHighlight";
import { showJobForm, showJobs } from "../side/panelState";
import { useStore } from "../state/store";
import { EntryIcon } from "../ui/EntryIcon";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { openDialog, openEntry, revealEntry } from "../workspace/actions";
import { entryById, pageChildren } from "../workspace/pageTree";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { Highlighted } from "./Highlighted";
import { suggestions } from "./suggestions";
import type { FindItem } from "./suggestions";

export function QuickFind(): ReactElement {
  const workspace = useWorkspace();
  const tree = useStore(workspace.state, (state) => state);
  const recent = useStore(workspace.tabs, (tabs) => tabs.recent);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{
    query: string;
    results: readonly FindItem[];
  } | null>(null);
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const mayAddJobs = useMayAddJobs();

  const wanted = query.trim();

  useEffect(() => {
    return workspace.client.onMessage((message) => {
      if (message.type === "search.results") {
        setFound({ query: message.query, results: message.results });
      }
    });
  }, [workspace]);

  useEffect(() => {
    if (wanted === "") return;
    const timer = setTimeout(() => {
      workspace.client.send({ type: "search.query", query: wanted });
    }, 80);
    return () => {
      clearTimeout(timer);
    };
  }, [workspace, wanted]);

  const results: readonly FindItem[] =
    wanted === ""
      ? suggestions(tree, recent, pageChildren(tree, ""))
      : found?.query === wanted
        ? found.results
        : [];
  const searching = wanted !== "" && found?.query !== wanted;
  const offersJob =
    mayAddJobs &&
    wanted.length >= 2 &&
    ["new job", "jobs", "schedule"].some((words) =>
      words.startsWith(wanted.toLowerCase()),
    );
  const count = results.length + (offersJob ? 1 : 0);
  const current = Math.min(active, count - 1);
  const highlight = useSlidingHighlight(list, current, "[role='option']");

  const close = (): void => {
    openDialog(workspace, null);
  };
  const newJob = (): void => {
    close();
    workspace.side.update((panel) => showJobForm(showJobs(panel), null));
  };
  const choose = (result: FindItem | undefined): void => {
    if (result === undefined) return;
    const entry =
      (result.pageId === null ? undefined : entryById(tree, result.pageId)) ??
      tree.entries.get(result.path);
    close();
    if (entry === undefined) return;
    revealEntry(workspace, entry);
    openEntry(workspace, entry);
  };

  return (
    <Modal label="Search" className="find" onClose={close}>
      <div className="find-input">
        <Icon name="search" />
        <input
          type="text"
          role="combobox"
          aria-label="Search pages"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={
            current >= 0 ? `${listId}-${current}` : undefined
          }
          aria-autocomplete="list"
          placeholder="Search pages"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setActive(
                stepIndex(
                  Array.from({ length: count }, () => false),
                  current,
                  event.key,
                ),
              );
            } else if (event.key === "Enter") {
              event.preventDefault();
              if (offersJob && current === results.length) newJob();
              else choose(results[current]);
            }
          }}
        />
      </div>
      <div className="modal-body">
        <p className="find-status" aria-live="polite">
          {wanted === ""
            ? "Recent"
            : searching
              ? "Searching…"
              : results.length === 0
                ? "No pages match"
                : `${results.length} ${results.length === 1 ? "page" : "pages"}`}
        </p>
        <ul
          ref={list}
          id={listId}
          role="listbox"
          aria-label="Results"
          className="find-list"
        >
          <li
            className="menu-highlight"
            aria-hidden="true"
            role="presentation"
            style={highlight}
          />
          {results.map((result, index) => (
            <li
              key={result.path}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === current}
              className="find-result"
              onPointerMove={() => {
                if (index !== current) setActive(index);
              }}
              onClick={() => {
                choose(result);
              }}
            >
              <EntryIcon
                entry={
                  result.pageId === null
                    ? undefined
                    : entryById(tree, result.pageId)
                }
              />
              <span>
                <strong>{result.title}</strong>
                {result.snippet !== "" && (
                  <small>
                    <Highlighted text={result.snippet} query={wanted} />
                  </small>
                )}
              </span>
            </li>
          ))}
          {offersJob && (
            <li
              id={`${listId}-${results.length}`}
              role="option"
              aria-selected={current === results.length}
              className="find-result"
              onPointerMove={() => {
                if (current !== results.length) setActive(results.length);
              }}
              onClick={newJob}
            >
              <Icon name="clock" />
              <span>
                <strong>New job</strong>
                <small>Give an agent instructions to run on a schedule</small>
              </span>
            </li>
          )}
        </ul>
      </div>
    </Modal>
  );
}
