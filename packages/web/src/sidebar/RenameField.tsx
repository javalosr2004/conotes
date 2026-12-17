import { useEffect, useRef, useState } from "react";
import type { ReactElement } from "react";

export function RenameField({
  title,
  label = "Page name",
  onDone,
}: {
  title: string;
  label?: string;
  onDone: (title: string | null) => void;
}): ReactElement {
  const field = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(title);
  const finished = useRef(false);
  const finish = (result: string | null): void => {
    if (finished.current) return;
    finished.current = true;
    onDone(result);
  };

  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);

  return (
    <input
      ref={field}
      className="tree-rename"
      aria-label={label}
      value={value}
      onChange={(event) => {
        setValue(event.target.value);
      }}
      onClick={(event) => {
        event.stopPropagation();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") finish(value);
        if (event.key === "Escape") finish(null);
      }}
      onBlur={() => {
        finish(value);
      }}
    />
  );
}
