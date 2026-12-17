import {
  autoUpdate,
  flip,
  offset,
  shift,
  size,
  useFloating,
} from "@floating-ui/react-dom";
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { KeyboardEvent, ReactElement, SyntheticEvent } from "react";
import { PickList, pickerKey } from "./PickList";
import type { PickItem } from "./PickList";
import { typedTrigger } from "./textTrigger";
import type { TypedTrigger } from "./textTrigger";

export interface PickerSpec<T extends PickItem> {
  char: string;
  onlyAtStart: boolean;
  label: string;
  empty: string;
  itemsFor: (query: string) => readonly T[];
  replace: (item: T) => string;
  onPick?: (item: T) => void;
}

export interface TextPicker {
  menu: ReactElement | null;
  keyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  track: (event: SyntheticEvent<HTMLTextAreaElement>) => void;
}

interface Open<T extends PickItem> {
  spec: PickerSpec<T>;
  trigger: TypedTrigger;
  items: readonly T[];
}

export function useTextPicker<T extends PickItem>(
  text: string,
  setText: (text: string) => void,
  specs: readonly PickerSpec<T>[],
): TextPicker {
  const [field, setField] = useState<HTMLTextAreaElement | null>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [closed, setClosed] = useState<string | null>(null);
  const [chosen, setChosen] = useState({ key: "", index: 0 });
  const moveTo = useRef<number | null>(null);
  const { refs, floatingStyles } = useFloating({
    placement: "top-start",
    strategy: "fixed",
    elements: { reference: field?.form ?? field },
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(6),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply: ({ availableHeight, rects, elements }) => {
          elements.floating.style.maxHeight = `${String(Math.max(120, Math.min(300, availableHeight)))}px`;
          elements.floating.style.width = `${String(Math.min(320, rects.reference.width))}px`;
        },
      }),
    ],
  });

  useLayoutEffect(() => {
    if (field === null || moveTo.current === null) return;
    field.setSelectionRange(moveTo.current, moveTo.current);
    setCaret(moveTo.current);
    moveTo.current = null;
  }, [field, text]);

  const open = ((): Open<T> | null => {
    if (caret === null) return null;
    for (const spec of specs) {
      const trigger = typedTrigger(text, caret, spec.char, spec.onlyAtStart);
      if (trigger === null) continue;
      const key = `${spec.char}${String(trigger.from)}`;
      if (closed === key) return null;
      return { spec, trigger, items: spec.itemsFor(trigger.query) };
    }
    return null;
  })();
  const key =
    open === null ? "" : `${open.spec.char}${String(open.trigger.from)}`;
  const active =
    open === null || chosen.key !== `${key}:${open.trigger.query}`
      ? 0
      : Math.min(chosen.index, open.items.length - 1);

  const pick = (item: T): void => {
    if (open === null) return;
    const inserted = open.spec.replace(item);
    moveTo.current = open.trigger.from + inserted.length;
    setText(
      text.slice(0, open.trigger.from) + inserted + text.slice(open.trigger.to),
    );
    open.spec.onPick?.(item);
  };

  return {
    menu:
      open === null
        ? null
        : createPortal(
            <PickList
              label={open.spec.label}
              items={open.items}
              active={active}
              empty={open.spec.empty}
              className="menu text-picker"
              style={floatingStyles}
              listRef={refs.setFloating}
              onActive={(index) => {
                setChosen({ key: `${key}:${open.trigger.query}`, index });
              }}
              onPick={pick}
            />,
            field?.closest("dialog") ?? document.body,
          ),
    keyDown: (event) => {
      if (open === null || event.nativeEvent.isComposing) return false;
      if (event.key === "Escape") {
        setClosed(key);
        event.preventDefault();
        event.stopPropagation();
        return true;
      }
      const next = pickerKey(event.key, open.items.length, active);
      if (next === null) return false;
      const item = open.items[active];
      if (next === "pick" && item !== undefined) pick(item);
      else if (next !== "pick")
        setChosen({ key: `${key}:${open.trigger.query}`, index: next });
      event.preventDefault();
      return true;
    },
    track: (event) => {
      setField(event.currentTarget);
      setCaret(
        document.activeElement === event.currentTarget
          ? event.currentTarget.selectionStart
          : null,
      );
    },
  };
}
