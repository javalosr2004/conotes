import "./menu.css";
import { useEffect, useRef } from "react";
import type { CSSProperties, ReactElement } from "react";
import { Icon } from "../ui/icons";
import type { IconName } from "../ui/icons";
import { ItemText } from "./ItemText";
import { isMenuKey, stepIndex } from "./menuNavigation";
import { useSlidingHighlight } from "./useSlidingHighlight";

export interface PickItem {
  id: string;
  label: string;
  detail?: string;
  icon?: IconName;
}

export function pickerKey(
  key: string,
  count: number,
  active: number,
): number | "pick" | null {
  if (isMenuKey(key)) {
    return count === 0
      ? null
      : stepIndex(Array(count).fill(false), active, key);
  }
  if (key === "Enter" || key === "Tab") return count > 0 ? "pick" : null;
  return null;
}

export function PickList<T extends PickItem>({
  label,
  items,
  active,
  empty,
  className,
  style,
  listRef,
  onActive,
  onPick,
}: {
  label: string;
  items: readonly T[];
  active: number;
  empty: string;
  className: string;
  style?: CSSProperties;
  listRef?: (element: HTMLElement | null) => void;
  onActive: (index: number) => void;
  onPick: (item: T) => void;
}): ReactElement {
  const list = useRef<HTMLDivElement | null>(null);
  const highlight = useSlidingHighlight(
    list,
    items.length === 0 ? -1 : active,
    "[role='option']",
  );

  useEffect(() => {
    const options = list.current?.querySelectorAll("[role='option']");
    options?.[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);

  return (
    <div
      ref={(element) => {
        list.current = element;
        listRef?.(element);
      }}
      className={className}
      role="listbox"
      tabIndex={-1}
      aria-label={label}
      style={style}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
    >
      <div className="menu-highlight" style={highlight} aria-hidden="true" />
      {items.length === 0 && (
        <p className="menu-empty" role="option" aria-disabled="true">
          {empty}
        </p>
      )}
      {items.map((item, index) => (
        <div
          key={item.id}
          role="option"
          aria-selected={index === active}
          className="menu-item"
          data-active={index === active}
          onPointerMove={() => {
            if (index !== active) onActive(index);
          }}
          onClick={() => {
            onPick(item);
          }}
        >
          {item.icon && <Icon name={item.icon} />}
          <ItemText label={item.label} detail={item.detail} />
        </div>
      ))}
    </div>
  );
}
