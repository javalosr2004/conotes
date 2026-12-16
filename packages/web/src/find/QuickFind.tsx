import "./find.css";
import "../menus/menu.css";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactElement } from "react";
import type { FindResult } from "../connection/localMessages";
import { stepIndex } from "../menus/menuNavigation";
import { useSlidingHighlight } from "../menus/useSlidingHighlight";
import { useStore } from "../state/store";
import { Icon } from "../ui/icons";
import { Modal } from "../ui/Modal";
import { openDialog, openEntry, revealEntry } from "../workspace/actions";
import { entryById, pageChildren } from "../workspace/pageTree";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { Highlighted } from "./Highlighted";
import { suggestions } from "./suggestions";

export function QuickFind(): ReactElement {
  const workspace = useWorkspace();
  const tree = useStore(workspace.state, (state) => state);
  const recent = useStore(workspace.tabs, (tabs) => tabs.recent);
  const [query, setQuery] = useState("");
  const [request, setRequest] = useState({ id: 0, text: "" });
  const [found, setFound] = useState<{
    id: number;
    results: readonly FindResult[];
  } | null>(null);
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();

  useEffect(() => {
    return workspace.client.onMessage((message) => {
      if (
        message.type === "find.results" &&
        message.requestId === String(request.id)
      ) {
        setFound({ id: request.id, results: message.results });
      }
    });
  }, [workspace, request.id]);

  useEffect(() => {
    if (request.text === "") return;
    const timer = setTimeout(() => {
      workspace.client.send({
        type: "find.query",
        requestId: String(request.id),
        text: request.text,
      });
    }, 80);
    return () => {
      clearTimeout(timer);
    };
  }, [workspace, request]);

  const results: readonly FindResult[] =
    query.trim() === ""
      ? suggestions(tree, recent, pageChildren(tree, ""))
      : found?.id === request.id
        ? found.results
        : [];
  const searching = query.trim() !== "" && found?.id !== request.id;
  const current = Math.min(active, results.length - 1);
  const highlight = useSlidingHighlight(list, current, "[role='option']");

  const close = (): void => {
    openDialog(workspace, null);
  };
  const choose = (result: FindResult | undefined): void => {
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
          type="search"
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
            setRequest({ id: request.id + 1, text: event.target.value.trim() });
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setActive(
                stepIndex(
                  results.map(() => false),
                  current,
                  event.key,
                ),
              );
            } else if (event.key === "Enter") {
              event.preventDefault();
              choose(results[current]);
            }
          }}
        />
      </div>
      <div className="modal-body">
        <p className="find-status" aria-live="polite">
          {query.trim() === ""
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
              <Icon name="page" />
              <span>
                <strong>{result.title}</strong>
                {result.excerpt !== "" && (
                  <small>
                    <Highlighted
                      text={result.excerpt}
                      matches={result.matches}
                    />
                  </small>
                )}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
