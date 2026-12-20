import "./find.css";
import "../menus/menu.css";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { canEditAs } from "@conotes/core";
import { useMayAddJobs } from "../jobs/useJobs";
import { stepIndex } from "../menus/menuNavigation";
import { useSlidingHighlight } from "../menus/useSlidingHighlight";
import { showJobForm, showJobs } from "../side/panelState";
import { useStore } from "../state/store";
import { EntryIcon } from "../ui/EntryIcon";
import { Icon, commandIcon } from "../ui/icons";
import { slashList } from "../toolbar/commands";
import { shownHotkey } from "../ui/shownHotkey";
import { Modal } from "../ui/Modal";
import {
  createPage,
  createTemplate,
  openDialog,
  openEntry,
  revealEntry,
} from "../workspace/actions";
import {
  entryById,
  pageChildren,
  templateGroup,
  templatesOf,
} from "../workspace/pageTree";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { Highlighted } from "./Highlighted";
import { suggestions } from "./suggestions";
import type { FindItem } from "./suggestions";

interface FindAction {
  id: string;
  icon: ReactNode;
  title: string;
  detail: string;
  run: () => void;
}

function offered(wanted: string, words: readonly string[]): boolean {
  return (
    wanted.length >= 2 &&
    words.some((each) => each.startsWith(wanted.toLowerCase()))
  );
}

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
  const [picking, setPicking] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();
  const mayAddJobs = useMayAddJobs();

  const wanted = query.trim();
  useStore(workspace.runtime.items, (items) => items);
  const commands = workspace.runtime.app.commands;
  const matches =
    wanted === "" || workspace.account?.session.kind === "guest"
      ? []
      : commands
          .list()
          .filter(
            (item) =>
              item.id !== "find" &&
              !slashList.some((block) => block.id === item.id) &&
              item.name.toLowerCase().includes(wanted.toLowerCase()),
          );

  useEffect(() => {
    return workspace.client.onMessage((message) => {
      if (message.type === "search.results") {
        setFound({ query: message.query, results: message.results });
      }
    });
  }, [workspace]);

  useEffect(() => {
    if (picking || wanted === "") return;
    const timer = setTimeout(() => {
      workspace.client.send({ type: "search.query", query: wanted });
    }, 80);
    return () => {
      clearTimeout(timer);
    };
  }, [workspace, wanted, picking]);

  const close = (): void => {
    openDialog(workspace, null);
  };
  const templates = canEditAs(tree.access.role) ? templatesOf(tree) : [];
  const templateActions = templates
    .filter((template) =>
      template.title.toLowerCase().includes(wanted.toLowerCase()),
    )
    .map((template) => ({
      id: template.path,
      icon: <EntryIcon entry={template} />,
      title: template.title,
      detail: templateGroup(template),
      run: () => {
        close();
        createPage(workspace, null, template);
      },
    }));
  const results: readonly FindItem[] = picking
    ? []
    : wanted === ""
      ? suggestions(tree, recent, pageChildren(tree, ""))
      : found?.query === wanted
        ? found.results
        : [];
  const actions: readonly FindAction[] = picking
    ? templateActions
    : [
        ...(templates.length > 0 &&
        offered(wanted, ["new page from template", "templates"])
          ? [
              {
                id: "template",
                icon: <Icon name="template" />,
                title: "New page from template…",
                detail: "Start from a page in Templates",
                run: () => {
                  setPicking(true);
                  setQuery("");
                  setActive(0);
                },
              },
            ]
          : []),
        ...(canEditAs(tree.access.role) &&
        offered(wanted, ["new template", "templates"])
          ? [
              {
                id: "new-template",
                icon: <Icon name="template" />,
                title: "New template",
                detail: "Make a page others can start from",
                run: () => {
                  close();
                  createTemplate(workspace);
                },
              },
            ]
          : []),
        ...(mayAddJobs && offered(wanted, ["new job", "jobs", "schedule"])
          ? [
              {
                id: "job",
                icon: <Icon name="clock" />,
                title: "New job",
                detail: "Give an agent instructions to run on a schedule",
                run: () => {
                  close();
                  workspace.side.update((panel) =>
                    showJobForm(showJobs(panel), null),
                  );
                },
              },
            ]
          : []),
        ...matches.map((item) => ({
          id: "command:" + item.id,
          title: item.name,
          detail: item.hotkey ? shownHotkey(item.hotkey) : "",
          icon: <Icon name={commandIcon(item.icon)} />,
          run: () => {
            close();
            commands.run(item.id);
          },
        })),
      ];
  const searching = !picking && wanted !== "" && found?.query !== wanted;
  const count = results.length + actions.length;
  const current = Math.min(active, count - 1);
  const highlight = useSlidingHighlight(list, current, "[role='option']");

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
          aria-label={picking ? "Choose a template" : "Search pages"}
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={
            current >= 0 ? `${listId}-${current}` : undefined
          }
          aria-autocomplete="list"
          placeholder={picking ? "Choose a template" : "Search pages"}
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
              if (current >= results.length) {
                actions[current - results.length]?.run();
              } else choose(results[current]);
            }
          }}
        />
      </div>
      <div className="modal-body">
        <p className="find-status" aria-live="polite">
          {picking
            ? actions.length === 0
              ? "No templates match"
              : "Templates"
            : wanted === ""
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
          {actions.map((action, offset) => {
            const index = results.length + offset;
            return (
              <li
                key={action.id}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={current === index}
                className="find-result"
                onPointerMove={() => {
                  if (current !== index) setActive(index);
                }}
                onMouseDown={(event) => {
                  event.preventDefault();
                }}
                onClick={action.run}
              >
                {action.icon}
                <span>
                  <strong>{action.title}</strong>
                  {action.detail !== "" && <small>{action.detail}</small>}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}
