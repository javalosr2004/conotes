import "./toolbar.css";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactElement } from "react";
import { usePageEditor, usePageState } from "../page/PageEditorContext";
import { startThread } from "../side/panelState";
import { useWorkspace } from "../workspace/WorkspaceContext";
import { Icon } from "../ui/icons";
import { BlockMenuButton } from "./BlockMenuButton";
import { markItems } from "./commands";
import { useEditorFloating } from "./useEditorFloating";

const focusShortcut = "Alt+F10";

function toolbarButtons(bar: HTMLElement | null): HTMLElement[] {
  return [...(bar?.querySelectorAll<HTMLElement>("button") ?? [])];
}

export function SelectionBubble({
  commentOnly,
}: {
  commentOnly: boolean;
}): ReactElement | null {
  const { session, editor, pane, dock } = usePageEditor();
  const workspace = useWorkspace();
  const snapshot = usePageState((state) => state.snapshot);
  const proseFocused = usePageState((state) => state.proseFocused);
  const [menuOpen, setMenuOpen] = useState(false);
  const [inside, setInside] = useState(false);
  const bar = useRef<HTMLDivElement | null>(null);
  const hasSelection =
    snapshot !== null && !snapshot.empty && !snapshot.wholeBlocks;
  const visible = hasSelection && (proseFocused || inside || menuOpen);
  const { setFloating, style } = useEditorFloating({
    rect: visible ? () => editor.selectionRect() : null,
    placement: "top",
    fallback: "bottom",
    boundary: pane,
    avoid: dock,
    limitHeight: null,
    revision: snapshot?.selection,
  });

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (!(event.altKey && event.key === "F10") || !hasSelection) return;
      event.preventDefault();
      event.stopPropagation();
      toolbarButtons(bar.current)[0]?.focus();
    };
    session.place.addEventListener("keydown", onKeyDown, true);
    return () => {
      session.place.removeEventListener("keydown", onKeyDown, true);
    };
  }, [session, hasSelection]);

  if (!visible) return null;

  const moveFocus = (event: KeyboardEvent<HTMLDivElement>): void => {
    const buttons = toolbarButtons(bar.current);
    const at = buttons.findIndex((button) => button === document.activeElement);
    if (event.key === "Escape") {
      event.preventDefault();
      editor.focus();
      return;
    }
    const step =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0 || at === -1) return;
    event.preventDefault();
    buttons[(at + step + buttons.length) % buttons.length]?.focus();
  };

  return (
    <div
      ref={(element) => {
        bar.current = element;
        setFloating(element);
      }}
      className="bubble"
      role="toolbar"
      aria-label="Selection"
      aria-keyshortcuts={focusShortcut}
      style={style}
      onKeyDown={moveFocus}
      onFocus={() => {
        setInside(true);
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setInside(false);
        }
      }}
    >
      {!commentOnly && (
        <>
          <BlockMenuButton
            placement="bottom-start"
            onOpenChange={setMenuOpen}
          />
          <span className="tool-separator" />
        </>
      )}
      {!commentOnly &&
        markItems.map((item) => (
          <button
            key={item.mark}
            type="button"
            className="button icon tool-button"
            aria-label={item.label}
            title={item.label}
            aria-pressed={snapshot.marks.includes(item.mark)}
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClick={() => {
              editor.run(item.mark);
            }}
          >
            <Icon name={item.icon} />
          </button>
        ))}
      {!commentOnly && <span className="tool-separator" />}
      <button
        type="button"
        className="button icon tool-button"
        aria-label="Comment"
        title="Comment"
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onClick={() => {
          const anchor = editor.selectionAnchor();
          if (anchor === null) return;
          workspace.side.update((panel) =>
            startThread(panel, { pageId: session.pageId, anchor }),
          );
        }}
      >
        <Icon name="comment" />
      </button>
    </div>
  );
}
