import "../menus/menu.css";
import "../ui/field.css";
import "./iconPicker.css";
import {
  autoUpdate,
  flip,
  offset,
  shift,
  useFloating,
} from "@floating-ui/react-dom";
import { pageIconSchema } from "@conotes/protocol";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactElement } from "react";

const choices = [
  "📄",
  "📝",
  "📌",
  "📎",
  "📚",
  "📖",
  "📓",
  "🗂️",
  "📁",
  "📊",
  "📈",
  "📅",
  "✅",
  "⭐",
  "💡",
  "🔥",
  "🚀",
  "🎯",
  "🏆",
  "🎉",
  "❤️",
  "👍",
  "👀",
  "🧠",
  "🤖",
  "💬",
  "🔒",
  "🔑",
  "🛠️",
  "⚙️",
  "🧪",
  "🐛",
  "🌱",
  "🌍",
  "🏠",
  "✈️",
  "🎨",
  "🎵",
  "☕",
  "🍅",
];

const columns = 8;

function step(key: string, at: number): number | null {
  const last = choices.length - 1;
  switch (key) {
    case "ArrowRight":
      return Math.min(last, at + 1);
    case "ArrowLeft":
      return Math.max(0, at - 1);
    case "ArrowDown":
      return Math.min(last, at + columns);
    case "ArrowUp":
      return Math.max(0, at - columns);
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return null;
  }
}

export function IconPicker({
  anchor,
  current,
  onPick,
  onClose,
}: {
  anchor: HTMLElement;
  current: string | null;
  onPick: (icon: string | null) => void;
  onClose: () => void;
}): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const refusedId = useId();
  const [typed, setTyped] = useState("");
  const [refused, setRefused] = useState(false);
  const [focusAt, setFocusAt] = useState(() =>
    Math.max(0, choices.indexOf(current ?? "")),
  );
  const { refs, floatingStyles } = useFloating({
    placement: "bottom-start",
    strategy: "fixed",
    transform: false,
    elements: { reference: anchor },
    whileElementsMounted: autoUpdate,
    middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
  });

  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    element.showPopover();
    field.current?.focus();
    return () => {
      if (element.isConnected) element.hidePopover();
    };
  }, []);

  useEffect(() => {
    const closeOutside = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (box.current?.contains(target) || anchor.contains(target)) return;
      onClose();
    };
    document.addEventListener("pointerdown", closeOutside, true);
    return () => {
      document.removeEventListener("pointerdown", closeOutside, true);
    };
  }, [anchor, onClose]);

  const close = (): void => {
    onClose();
    anchor.focus({ preventScroll: true });
  };
  const pick = (icon: string | null): void => {
    close();
    onPick(icon);
  };
  const pickTyped = (): void => {
    const icon = pageIconSchema.safeParse(typed.trim());
    if (icon.success) pick(icon.data);
    else setRefused(true);
  };
  const onGridKey = (event: KeyboardEvent): void => {
    const next = step(event.key, focusAt);
    if (next === null) return;
    event.preventDefault();
    setFocusAt(next);
    grid.current?.querySelectorAll("button")[next]?.focus();
  };

  return (
    <div
      ref={(element) => {
        box.current = element;
        refs.setFloating(element);
      }}
      popover="manual"
      role="dialog"
      aria-label="Page icon"
      className="menu icon-picker"
      style={floatingStyles}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
    >
      <div className="icon-picker-field">
        <input
          ref={field}
          type="text"
          className="field-input is-small"
          aria-label="Emoji"
          aria-invalid={refused}
          aria-describedby={refused ? refusedId : undefined}
          placeholder="Type or paste an emoji"
          autoComplete="off"
          spellCheck={false}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setRefused(false);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            pickTyped();
          }}
        />
        {current !== null && (
          <button
            type="button"
            className="button icon-picker-remove"
            onClick={() => {
              pick(null);
            }}
          >
            Remove
          </button>
        )}
      </div>
      {refused && (
        <p id={refusedId} className="form-error icon-picker-refused">
          Use a single emoji
        </p>
      )}
      <div
        ref={grid}
        role="group"
        aria-label="Common emoji"
        className="icon-picker-grid"
        onKeyDown={onGridKey}
      >
        {choices.map((icon, index) => (
          <button
            key={icon}
            type="button"
            className="icon-picker-choice"
            tabIndex={index === focusAt ? 0 : -1}
            aria-pressed={icon === current}
            onFocus={() => {
              setFocusAt(index);
            }}
            onClick={() => {
              pick(icon);
            }}
          >
            {icon}
          </button>
        ))}
      </div>
    </div>
  );
}
