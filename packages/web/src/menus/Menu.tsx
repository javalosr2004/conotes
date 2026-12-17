import "./menu.css";
import {
  autoUpdate,
  flip,
  offset,
  shift,
  size,
  useFloating,
} from "@floating-ui/react-dom";
import type { Placement, ReferenceType } from "@floating-ui/react-dom";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactElement } from "react";
import { PageEmoji } from "../ui/EntryIcon";
import { Icon } from "../ui/icons";
import type { IconName } from "../ui/icons";
import { ItemText } from "./ItemText";
import { firstEnabled, isMenuKey, stepIndex } from "./menuNavigation";
import { useSlidingHighlight } from "./useSlidingHighlight";

export interface MenuItem {
  id: string;
  label: string;
  icon?: IconName;
  emoji?: string;
  disabled?: boolean;
  checked?: boolean;
  danger?: boolean;
  section?: string;
  detail?: string;
  unread?: boolean;
  onSelect: () => void;
}

export type MenuCloseReason = "choose" | "escape" | "tab" | "outside";

export function Menu({
  label,
  anchor,
  items,
  placement = "bottom-start",
  className = "menu",
  onClose,
}: {
  label: string;
  anchor: ReferenceType;
  items: readonly MenuItem[];
  placement?: Placement;
  className?: string;
  onClose: (reason: MenuCloseReason) => void;
}): ReactElement {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const disabled = items.map((item) => item.disabled === true);
  const [active, setActive] = useState(() => firstEnabled(disabled));
  const [opener] = useState(() =>
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const highlight = useSlidingHighlight(list, active, "[role^='menuitem']");
  const { refs, floatingStyles } = useFloating({
    placement,
    strategy: "fixed",
    transform: false,
    elements: { reference: anchor },
    whileElementsMounted: autoUpdate,
    middleware: [
      offset(6),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply: ({ availableHeight, elements }) => {
          elements.floating.style.maxHeight = `${Math.max(120, Math.min(360, availableHeight))}px`;
        },
      }),
    ],
  });

  useLayoutEffect(() => {
    const element = list.current;
    if (element === null) return;
    element.showPopover();
    return () => {
      if (element.isConnected) element.hidePopover();
    };
  }, []);

  useEffect(() => {
    const item = list.current?.querySelectorAll("[role^='menuitem']")[active];
    if (item instanceof HTMLElement) item.focus({ preventScroll: false });
    else list.current?.focus();
  }, [active]);

  useEffect(() => {
    const closeOutside = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (list.current?.contains(target)) return;
      if (anchor instanceof Element && anchor.contains(target)) return;
      onClose("outside");
    };
    document.addEventListener("pointerdown", closeOutside, true);
    return () => {
      document.removeEventListener("pointerdown", closeOutside, true);
    };
  }, [anchor, onClose]);

  const close = (reason: MenuCloseReason): void => {
    onClose(reason);
    opener?.focus({ preventScroll: true });
  };

  const choose = (item: MenuItem): void => {
    if (item.disabled === true) return;
    close("choose");
    item.onSelect();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (isMenuKey(event.key)) {
      event.preventDefault();
      setActive(stepIndex(disabled, active, event.key));
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close("escape");
    } else if (event.key === "Tab") {
      close("tab");
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const item = items[active];
      if (item !== undefined) choose(item);
    }
  };

  return (
    <div
      ref={(element) => {
        list.current = element;
        refs.setFloating(element);
      }}
      popover="manual"
      id={id}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      className={className}
      style={floatingStyles}
      onKeyDown={onKeyDown}
    >
      <div className="menu-highlight" style={highlight} aria-hidden="true" />
      {items.map((item, index) => [
        item.section !== undefined &&
          item.section !== items[index - 1]?.section && (
            <div
              key={`section-${item.section}`}
              className="menu-section"
              role="presentation"
            >
              {item.section}
            </div>
          ),
        <button
          key={item.id}
          type="button"
          role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
          aria-checked={item.checked}
          aria-disabled={item.disabled}
          tabIndex={index === active ? 0 : -1}
          className="menu-item"
          data-active={index === active}
          data-danger={item.danger}
          onPointerMove={() => {
            if (item.disabled !== true && index !== active) setActive(index);
          }}
          onClick={() => {
            choose(item);
          }}
        >
          {item.emoji !== undefined ? (
            <PageEmoji icon={item.emoji} />
          ) : (
            item.icon && <Icon name={item.icon} />
          )}
          <ItemText label={item.label} detail={item.detail} />
          {item.unread === true && (
            <span className="unread-dot" aria-label="New" />
          )}
          {item.checked === true && <Icon name="check" />}
        </button>,
      ])}
    </div>
  );
}
