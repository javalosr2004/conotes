import "./toolbar.css";
import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactElement } from "react";
import { usePageEditor, usePageState } from "../page/PageEditorContext";
import { startComment } from "../comments/commentActions";
import { Icon } from "../ui/icons";
import { BlockMenuButton } from "./BlockMenuButton";
import { LinkForm } from "./LinkForm";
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
  const snapshot = usePageState((state) => state.snapshot);
  const proseFocused = usePageState((state) => state.proseFocused);
  const commenting = usePageState((state) => state.comments.card !== null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [inside, setInside] = useState(false);
  const [linking, setLinking] = useState(false);
  const bar = useRef<HTMLDivElement | null>(null);
  const hasSelection = snapshot !== null && !snapshot.empty;
  const textual = !commentOnly && snapshot?.wholeBlocks === false;
  const visible =
    hasSelection && !commenting && (proseFocused || inside || menuOpen);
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

  if (!visible) {
    if (linking) setLinking(false);
    return null;
  }

  const moveFocus = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (linking) return;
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
      {linking ? (
        <LinkForm
          onDone={() => {
            setLinking(false);
            editor.focus();
          }}
        />
      ) : (
        <>
          {textual && (
            <>
              <BlockMenuButton
                placement="bottom-start"
                onOpenChange={setMenuOpen}
              />
              <span className="tool-separator" />
            </>
          )}
          {textual &&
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
          {textual && (
            <button
              type="button"
              className="button icon tool-button"
              aria-label="Link"
              title="Link"
              aria-pressed={snapshot.link !== null}
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={() => {
                setLinking(true);
              }}
            >
              <Icon name="link" />
            </button>
          )}
          {textual && <span className="tool-separator" />}
          <button
            type="button"
            className="button icon tool-button"
            aria-label="Comment"
            title="Comment"
            onMouseDown={(event) => {
              event.preventDefault();
            }}
            onClick={() => {
              startComment(session);
            }}
          >
            <Icon name="comment" />
          </button>
        </>
      )}
    </div>
  );
}
