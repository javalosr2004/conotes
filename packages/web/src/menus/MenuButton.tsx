import { useCallback, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import type { Placement } from "@floating-ui/react-dom";
import { Menu } from "./Menu";
import type { MenuItem } from "./Menu";

export function MenuButton({
  label,
  menuLabel = label,
  className = "button",
  menuClassName,
  items,
  placement,
  keepFocus = false,
  showLabel = false,
  onOpenChange,
  children,
}: {
  label: string;
  menuLabel?: string;
  className?: string;
  menuClassName?: string;
  items: readonly MenuItem[];
  placement?: Placement;
  keepFocus?: boolean;
  showLabel?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}): ReactElement {
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [open, setOpenState] = useState(false);
  const setOpen = useCallback(
    (next: boolean) => {
      setOpenState(next);
      onOpenChange?.(next);
    },
    [onOpenChange],
  );
  const close = useCallback(() => {
    setOpen(false);
  }, [setOpen]);

  return (
    <>
      <button
        ref={setTrigger}
        type="button"
        className={className}
        aria-label={showLabel ? undefined : label}
        title={showLabel ? undefined : label}
        aria-haspopup="menu"
        aria-expanded={open}
        onMouseDown={(event) => {
          if (keepFocus) event.preventDefault();
        }}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {children}
      </button>
      {open && trigger !== null && (
        <Menu
          label={menuLabel}
          anchor={trigger}
          items={items}
          {...(placement === undefined ? {} : { placement })}
          {...(menuClassName === undefined ? {} : { className: menuClassName })}
          onClose={close}
        />
      )}
    </>
  );
}
